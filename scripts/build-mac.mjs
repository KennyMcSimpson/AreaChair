#!/usr/bin/env node
import crypto from 'node:crypto';
import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..');

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

const ICNS_PNG_DIMENSIONS = Object.freeze({
  icp4: 16,
  icp5: 32,
  ic11: 32,
  ic12: 64,
  ic07: 128,
  ic13: 256,
  ic08: 256,
  ic14: 512,
  ic09: 512,
  ic10: 1024,
});

const ICO_SIZE_TO_ICNS_TYPES = Object.freeze({
  16: Object.freeze(['icp4']),
  32: Object.freeze(['icp5', 'ic11']),
  64: Object.freeze(['ic12']),
  128: Object.freeze(['ic07']),
  256: Object.freeze(['ic08', 'ic13']),
  512: Object.freeze(['ic09', 'ic14']),
  1024: Object.freeze(['ic10']),
});

const VALID_ARCHES = new Set(['arm64', 'x64']);

export const MACOS_LAUNCHER_OBJC_SOURCE = `#import <Cocoa/Cocoa.h>
#import <dispatch/dispatch.h>
#import <fcntl.h>
#import <mach-o/dyld.h>
#import <signal.h>
#import <stdio.h>
#import <stdlib.h>
#import <string.h>
#import <sys/stat.h>
#import <unistd.h>

#ifndef AREACHAIR_VERSION
#define AREACHAIR_VERSION "0.3.0"
#endif

static NSString *ACResolveSiblingBinaryPath(void) {
  uint32_t size = 0;
  _NSGetExecutablePath(NULL, &size);
  if (size == 0) return nil;
  char *rawBuf = (char *)calloc(size + 1, 1);
  if (!rawBuf) return nil;
  if (_NSGetExecutablePath(rawBuf, &size) != 0) {
    free(rawBuf);
    return nil;
  }
  char *resolved = realpath(rawBuf, NULL);
  NSString *exePath = resolved
    ? [NSString stringWithUTF8String:resolved]
    : [NSString stringWithUTF8String:rawBuf];
  if (resolved) free(resolved);
  free(rawBuf);
  NSString *dir = [exePath stringByDeletingLastPathComponent];
  return [dir stringByAppendingPathComponent:@"areachair-bin"];
}

static BOOL ACHasUserCliArgs(int argc, const char *argv[]) {
  for (int i = 1; i < argc; i++) {
    const char *arg = argv[i];
    if (!arg) continue;
    if (strncmp(arg, "-psn_", 5) == 0) {
      continue;
    }
    if (strncmp(arg, "-NS", 3) == 0 || strncmp(arg, "-Apple", 6) == 0) {
      if (i + 1 < argc && argv[i + 1] && argv[i + 1][0] != '-') {
        const char *val = argv[++i];
        if (val[0] == '(') {
          while (strchr(val, ')') == NULL && i + 1 < argc && argv[i + 1]) {
            val = argv[++i];
          }
        }
      }
      continue;
    }
    return YES;
  }
  return NO;
}

static NSDictionary<NSString *, NSString *> *ACBuildAugmentedEnvironment(void) {
  NSMutableDictionary<NSString *, NSString *> *env =
    [[[NSProcessInfo processInfo] environment] mutableCopy];
  NSString *home = NSHomeDirectory();
  NSArray<NSString *> *extraDirs = @[
    @"/opt/homebrew/bin",
    @"/opt/homebrew/sbin",
    @"/usr/local/bin",
    @"/opt/local/bin",
    [home stringByAppendingPathComponent:@".local/bin"],
    [home stringByAppendingPathComponent:@".npm-global/bin"],
    [home stringByAppendingPathComponent:@".volta/bin"],
    [home stringByAppendingPathComponent:@".bun/bin"],
    [home stringByAppendingPathComponent:@".cargo/bin"],
    [home stringByAppendingPathComponent:@".asdf/shims"],
    [home stringByAppendingPathComponent:@".mise/shims"],
    @"/Applications/Ollama.app/Contents/Resources",
  ];
  NSString *currentPath = env[@"PATH"] ?: @"/usr/bin:/bin:/usr/sbin:/sbin";
  NSMutableArray<NSString *> *parts = [NSMutableArray array];
  NSMutableSet<NSString *> *seen = [NSMutableSet set];
  for (NSString *entry in [currentPath componentsSeparatedByString:@":"]) {
    if (entry.length > 0 && ![seen containsObject:entry]) {
      [parts addObject:entry];
      [seen addObject:entry];
    }
  }
  NSFileManager *fm = [NSFileManager defaultManager];
  for (NSString *dir in extraDirs) {
    BOOL isDir = NO;
    if (dir.length > 0 && ![seen containsObject:dir] &&
        [fm fileExistsAtPath:dir isDirectory:&isDir] && isDir) {
      [parts addObject:dir];
      [seen addObject:dir];
    }
  }
  env[@"PATH"] = [parts componentsJoinedByString:@":"];
  return env;
}

static NSString *ACDecodeLossyUTF8(NSData *data) {
  if (data.length == 0) return @"";
  NSString *utf8 = [[NSString alloc] initWithData:data encoding:NSUTF8StringEncoding];
  if (utf8) return utf8;
  return [[NSString alloc] initWithData:data encoding:NSISOLatin1StringEncoding] ?: @"";
}

static NSData *ACRedactLogData(NSData *data) {
  if (data.length == 0) return data;
  NSString *text = ACDecodeLossyUTF8(data);
  if (text.length == 0) return data;
  static NSRegularExpression *fragRe = nil;
  static NSRegularExpression *jsonRe = nil;
  static dispatch_once_t onceToken;
  dispatch_once(&onceToken, ^{
    fragRe = [NSRegularExpression regularExpressionWithPattern:@"#token=[0-9A-Za-z_-]+"
                                                       options:0
                                                         error:nil];
    jsonRe = [NSRegularExpression regularExpressionWithPattern:@"\\"token\\"\\\\s*:\\\\s*\\"[^\\"]*\\""
                                                       options:0
                                                         error:nil];
  });
  NSString *redacted = text;
  if (fragRe) {
    redacted = [fragRe stringByReplacingMatchesInString:redacted
                                                options:0
                                                  range:NSMakeRange(0, redacted.length)
                                           withTemplate:@"#token=[REDACTED]"];
  }
  if (jsonRe) {
    redacted = [jsonRe stringByReplacingMatchesInString:redacted
                                                options:0
                                                  range:NSMakeRange(0, redacted.length)
                                           withTemplate:@"\\"token\\":\\"[REDACTED]\\""];
  }
  return [redacted dataUsingEncoding:NSUTF8StringEncoding] ?: data;
}

static BOOL ACIsLoopbackStudioURL(NSString *urlString) {
  if (![urlString isKindOfClass:[NSString class]] || urlString.length == 0) return NO;
  NSURL *url = [NSURL URLWithString:urlString];
  if (!url) return NO;
  NSString *scheme = url.scheme.lowercaseString;
  NSString *host = url.host;
  return [scheme isEqualToString:@"http"] &&
         [host isEqualToString:@"127.0.0.1"] &&
         url.port != nil;
}

static NSDictionary *ACExtractStudioJsonObject(NSString *text) {
  if (text.length == 0) return nil;
  NSUInteger cursor = 0;
  while (cursor < text.length) {
    NSRange openRange = [text rangeOfString:@"{"
                                    options:0
                                      range:NSMakeRange(cursor, text.length - cursor)];
    if (openRange.location == NSNotFound) break;
    NSUInteger start = openRange.location;
    NSInteger depth = 0;
    BOOL inString = NO;
    BOOL escaped = NO;
    BOOL closed = NO;
    for (NSUInteger i = start; i < text.length; i++) {
      unichar c = [text characterAtIndex:i];
      if (inString) {
        if (escaped) {
          escaped = NO;
        } else if (c == '\\\\') {
          escaped = YES;
        } else if (c == '"') {
          inString = NO;
        }
        continue;
      }
      if (c == '"') {
        inString = YES;
      } else if (c == '{') {
        depth++;
      } else if (c == '}') {
        depth--;
        if (depth == 0) {
          closed = YES;
          NSString *candidate = [text substringWithRange:NSMakeRange(start, i - start + 1)];
          NSData *jsonData = [candidate dataUsingEncoding:NSUTF8StringEncoding];
          if (jsonData) {
            id obj = [NSJSONSerialization JSONObjectWithData:jsonData options:0 error:nil];
            if ([obj isKindOfClass:[NSDictionary class]] &&
                [((NSDictionary *)obj)[@"url"] isKindOfClass:[NSString class]]) {
              return (NSDictionary *)obj;
            }
          }
          cursor = i + 1;
          break;
        }
      }
    }
    if (!closed) {
      cursor = start + 1;
    }
  }
  return nil;
}

@interface AreaChairAppDelegate : NSObject <NSApplicationDelegate>
@property (nonatomic, copy) NSString *binaryPath;
@property (nonatomic, copy) NSString *logPath;
@property (nonatomic, copy) NSString *studioURL;
@property (nonatomic, strong) NSNumber *studioPort;
@property (nonatomic, strong) NSTask *serverTask;
@property (nonatomic, strong) NSPipe *stdoutPipe;
@property (nonatomic, strong) NSPipe *stderrPipe;
@property (nonatomic, strong) NSFileHandle *logHandle;
@property (nonatomic, strong) NSMutableData *stdoutBuffer;
@property (nonatomic, strong) NSStatusItem *statusItem;
@property (nonatomic, strong) NSMenuItem *infoMenuItem;
@property (nonatomic, strong) dispatch_source_t sigIntSource;
@property (nonatomic, strong) dispatch_source_t sigTermSource;
@property (atomic, assign) BOOL shuttingDown;
@property (atomic, assign) BOOL urlCaptured;
@end

@implementation AreaChairAppDelegate

- (instancetype)initWithBinaryPath:(NSString *)binaryPath {
  self = [super init];
  if (self) {
    _binaryPath = [binaryPath copy];
    _stdoutBuffer = [NSMutableData data];
  }
  return self;
}

- (void)applicationDidFinishLaunching:(NSNotification *)notification {
  (void)notification;
  [self setupSignalHandlers];
  [self setupStatusItem];
  [self prepareLogFile];
  [self startServer];
}

- (void)setupSignalHandlers {
  signal(SIGINT, SIG_IGN);
  signal(SIGTERM, SIG_IGN);
  __weak typeof(self) weakSelf = self;
  self.sigIntSource = dispatch_source_create(DISPATCH_SOURCE_TYPE_SIGNAL, SIGINT, 0, dispatch_get_main_queue());
  dispatch_source_set_event_handler(self.sigIntSource, ^{
    (void)weakSelf;
    [NSApp terminate:nil];
  });
  dispatch_resume(self.sigIntSource);

  self.sigTermSource = dispatch_source_create(DISPATCH_SOURCE_TYPE_SIGNAL, SIGTERM, 0, dispatch_get_main_queue());
  dispatch_source_set_event_handler(self.sigTermSource, ^{
    (void)weakSelf;
    [NSApp terminate:nil];
  });
  dispatch_resume(self.sigTermSource);
}

- (void)setupStatusItem {
  self.statusItem = [[NSStatusBar systemStatusBar] statusItemWithLength:NSVariableStatusItemLength];
  NSStatusBarButton *button = self.statusItem.button;
  if (button) {
    NSImage *icon = [[NSBundle mainBundle] imageForResource:@"AreaChair"];
    if (icon) {
      [icon setSize:NSMakeSize(18, 18)];
      [icon setTemplate:NO];
      button.image = icon;
      button.title = @"";
      button.toolTip = @"AreaChair Editorial Review Studio";
    } else {
      button.title = @"AreaChair";
      button.toolTip = @"AreaChair Editorial Review Studio";
    }
  }

  NSMenu *menu = [[NSMenu alloc] initWithTitle:@"AreaChair"];
  NSMenuItem *openItem = [[NSMenuItem alloc] initWithTitle:@"Open AreaChair Studio"
                                                    action:@selector(openStudioAction:)
                                             keyEquivalent:@"o"];
  openItem.target = self;
  [menu addItem:openItem];

  NSMenuItem *copyItem = [[NSMenuItem alloc] initWithTitle:@"Copy Local Studio URL"
                                                    action:@selector(copyUrlAction:)
                                             keyEquivalent:@"c"];
  copyItem.target = self;
  [menu addItem:copyItem];

  [menu addItem:[NSMenuItem separatorItem]];

  NSString *initialLabel = [NSString stringWithFormat:@"AreaChair v%s (starting...)", AREACHAIR_VERSION];
  self.infoMenuItem = [[NSMenuItem alloc] initWithTitle:initialLabel action:nil keyEquivalent:@""];
  self.infoMenuItem.enabled = NO;
  [menu addItem:self.infoMenuItem];

  [menu addItem:[NSMenuItem separatorItem]];

  NSMenuItem *quitItem = [[NSMenuItem alloc] initWithTitle:@"Quit AreaChair"
                                                    action:@selector(terminate:)
                                             keyEquivalent:@"q"];
  quitItem.target = NSApp;
  [menu addItem:quitItem];

  self.statusItem.menu = menu;
}

- (void)prepareLogFile {
  NSString *logDir = [NSHomeDirectory() stringByAppendingPathComponent:@"Library/Logs/AreaChair"];
  NSFileManager *fm = [NSFileManager defaultManager];
  [fm createDirectoryAtPath:logDir
    withIntermediateDirectories:YES
                   attributes:@{NSFilePosixPermissions: @(0700)}
                        error:nil];
  chmod([logDir fileSystemRepresentation], 0700);
  self.logPath = [logDir stringByAppendingPathComponent:@"studio.log"];
  int fd = open([self.logPath fileSystemRepresentation], O_WRONLY | O_CREAT | O_APPEND, 0600);
  if (fd >= 0) {
    fchmod(fd, 0600);
    self.logHandle = [[NSFileHandle alloc] initWithFileDescriptor:fd closeOnDealloc:YES];
  }
}

- (void)appendLogData:(NSData *)data {
  if (data.length == 0) return;
  NSData *sanitized = ACRedactLogData(data);
  if (!sanitized || sanitized.length == 0) return;
  @synchronized (self) {
    if (!self.logHandle) return;
    @try {
      [self.logHandle writeData:sanitized];
    } @catch (NSException *ex) {
      (void)ex;
    }
  }
}

- (void)startServer {
  NSFileManager *fm = [NSFileManager defaultManager];
  if (!self.binaryPath || ![fm isExecutableFileAtPath:self.binaryPath]) {
    [self showErrorAndQuit:@"AreaChair runtime binary is missing or not executable."];
    return;
  }

  NSTask *task = [[NSTask alloc] init];
  task.executableURL = [NSURL fileURLWithPath:self.binaryPath];
  task.arguments = @[@"studio", @"--no-open", @"--json"];
  task.environment = ACBuildAugmentedEnvironment();
  task.standardInput = [NSFileHandle fileHandleWithNullDevice];

  NSPipe *outPipe = [NSPipe pipe];
  NSPipe *errPipe = [NSPipe pipe];
  self.stdoutPipe = outPipe;
  self.stderrPipe = errPipe;
  task.standardOutput = outPipe;
  task.standardError = errPipe;

  __weak typeof(self) weakSelf = self;
  [[errPipe fileHandleForReading] setReadabilityHandler:^(NSFileHandle *handle) {
    NSData *chunk = [handle availableData];
    if (chunk.length == 0) {
      [handle setReadabilityHandler:nil];
      return;
    }
    __strong typeof(weakSelf) strongSelf = weakSelf;
    if (!strongSelf) return;
    [strongSelf appendLogData:chunk];
  }];

  [[outPipe fileHandleForReading] setReadabilityHandler:^(NSFileHandle *handle) {
    NSData *chunk = [handle availableData];
    if (chunk.length == 0) {
      [handle setReadabilityHandler:nil];
      return;
    }
    __strong typeof(weakSelf) strongSelf = weakSelf;
    if (!strongSelf) return;
    [strongSelf appendLogData:chunk];
    @synchronized (strongSelf) {
      if (!strongSelf.urlCaptured && strongSelf.stdoutBuffer.length < 65536) {
        [strongSelf.stdoutBuffer appendData:chunk];
        NSString *accum = ACDecodeLossyUTF8(strongSelf.stdoutBuffer);
        NSDictionary *parsed = ACExtractStudioJsonObject(accum);
        NSString *url = parsed ? parsed[@"url"] : nil;
        NSNumber *port = parsed ? parsed[@"port"] : nil;
        if (ACIsLoopbackStudioURL(url)) {
          strongSelf.urlCaptured = YES;
          strongSelf.studioURL = url;
          strongSelf.studioPort = [port isKindOfClass:[NSNumber class]] ? port : nil;
          dispatch_async(dispatch_get_main_queue(), ^{
            if (strongSelf.studioPort) {
              strongSelf.infoMenuItem.title = [NSString stringWithFormat:@"AreaChair v%s (127.0.0.1:%@)",
                AREACHAIR_VERSION, strongSelf.studioPort];
            } else {
              strongSelf.infoMenuItem.title = [NSString stringWithFormat:@"AreaChair v%s (running)",
                AREACHAIR_VERSION];
            }
            [strongSelf openStudioUrl:url];
          });
        }
      }
    }
  }];

  task.terminationHandler = ^(NSTask *finished) {
    int status = finished.terminationStatus;
    dispatch_async(dispatch_get_main_queue(), ^{
      __strong typeof(weakSelf) strongSelf = weakSelf;
      if (!strongSelf) return;
      BOOL isShuttingDown = NO;
      BOOL didCapture = NO;
      @synchronized (strongSelf) {
        isShuttingDown = strongSelf.shuttingDown;
        didCapture = strongSelf.urlCaptured;
      }
      if (isShuttingDown) return;
      if (!didCapture) {
        NSString *msg = [NSString stringWithFormat:
          @"The local Studio server exited early (code %d).\\nSee log: %@",
          status, strongSelf.logPath ?: @"~/Library/Logs/AreaChair/studio.log"];
        [strongSelf showErrorAndQuit:msg];
      } else {
        [NSApp terminate:nil];
      }
    });
  };

  self.serverTask = task;
  NSError *launchErr = nil;
  if (![task launchAndReturnError:&launchErr]) {
    NSString *msg = [NSString stringWithFormat:@"Failed to launch AreaChair server: %@",
      launchErr.localizedDescription ?: @"unknown error"];
    [self showErrorAndQuit:msg];
  }
}

- (void)openStudioUrl:(NSString *)urlString {
  if (!ACIsLoopbackStudioURL(urlString)) return;
  NSString *homeApps = [NSHomeDirectory() stringByAppendingPathComponent:@"Applications"];
  NSArray<NSString *> *roots = @[@"/Applications", homeApps];
  NSArray<NSString *> *relBrowsers = @[
    @"Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
    @"Google Chrome.app/Contents/MacOS/Google Chrome",
    @"Brave Browser.app/Contents/MacOS/Brave Browser",
    @"Chromium.app/Contents/MacOS/Chromium",
  ];
  NSFileManager *fm = [NSFileManager defaultManager];
  for (NSString *root in roots) {
    for (NSString *rel in relBrowsers) {
      NSString *exe = [root stringByAppendingPathComponent:rel];
      if ([fm isExecutableFileAtPath:exe]) {
        @try {
          NSTask *browserTask = [[NSTask alloc] init];
          browserTask.executableURL = [NSURL fileURLWithPath:exe];
          browserTask.arguments = @[
            [NSString stringWithFormat:@"--app=%@", urlString],
            @"--window-size=1400,920",
          ];
          browserTask.standardInput = [NSFileHandle fileHandleWithNullDevice];
          browserTask.standardOutput = [NSFileHandle fileHandleWithNullDevice];
          browserTask.standardError = [NSFileHandle fileHandleWithNullDevice];
          NSError *err = nil;
          if ([browserTask launchAndReturnError:&err]) {
            return;
          }
        } @catch (NSException *ex) {
          (void)ex;
        }
      }
    }
  }
  NSURL *url = [NSURL URLWithString:urlString];
  if (url) {
    [[NSWorkspace sharedWorkspace] openURL:url];
  }
}

- (void)openStudioAction:(id)sender {
  (void)sender;
  if (self.studioURL) {
    [self openStudioUrl:self.studioURL];
  }
}

- (void)copyUrlAction:(id)sender {
  (void)sender;
  if (!self.studioURL) return;
  NSPasteboard *pb = [NSPasteboard generalPasteboard];
  [pb clearContents];
  [pb setString:self.studioURL forType:NSPasteboardTypeString];
}

- (BOOL)applicationShouldHandleReopen:(NSApplication *)sender hasVisibleWindows:(BOOL)flag {
  (void)sender;
  (void)flag;
  if (self.studioURL) {
    [self openStudioUrl:self.studioURL];
  }
  return YES;
}

- (void)showErrorAndQuit:(NSString *)message {
  NSAlert *alert = [[NSAlert alloc] init];
  alert.alertStyle = NSAlertStyleCritical;
  alert.messageText = @"AreaChair Failed to Start";
  alert.informativeText = message;
  [alert addButtonWithTitle:@"OK"];
  [alert runModal];
  [NSApp terminate:nil];
}

- (void)stopServer {
  @synchronized (self) {
    if (self.shuttingDown) return;
    self.shuttingDown = YES;
  }
  if (self.stdoutPipe) {
    [[self.stdoutPipe fileHandleForReading] setReadabilityHandler:nil];
  }
  if (self.stderrPipe) {
    [[self.stderrPipe fileHandleForReading] setReadabilityHandler:nil];
  }
  NSTask *task = self.serverTask;
  if (task && [task isRunning]) {
    pid_t pid = [task processIdentifier];
    [task terminate];
    for (int i = 0; i < 40; i++) {
      if (![task isRunning]) break;
      usleep(50000);
    }
    if ([task isRunning] && pid > 0) {
      kill(pid, SIGKILL);
      for (int i = 0; i < 10; i++) {
        if (![task isRunning]) break;
        usleep(50000);
      }
    }
  }
  @synchronized (self) {
    if (self.logHandle) {
      @try {
        [self.logHandle closeFile];
      } @catch (NSException *ex) {
        (void)ex;
      }
      self.logHandle = nil;
    }
  }
}

- (void)applicationWillTerminate:(NSNotification *)notification {
  (void)notification;
  [self stopServer];
}

@end

int main(int argc, const char *argv[]) {
  @autoreleasepool {
    NSString *binPath = ACResolveSiblingBinaryPath();
    if (ACHasUserCliArgs(argc, argv)) {
      if (!binPath || access([binPath fileSystemRepresentation], X_OK) != 0) {
        fprintf(stderr, "AreaChair launcher error: sibling runtime binary not found or not executable.\\n");
        return 1;
      }
      const char *binCPath = [binPath fileSystemRepresentation];
      char **forwarded = (char **)calloc((size_t)argc + 1, sizeof(char *));
      if (!forwarded) return 1;
      forwarded[0] = (char *)binCPath;
      for (int i = 1; i < argc; i++) {
        forwarded[i] = (char *)argv[i];
      }
      forwarded[argc] = NULL;
      execv(binCPath, forwarded);
      perror("AreaChair execv failed");
      free(forwarded);
      return 1;
    }

    NSApplication *app = [NSApplication sharedApplication];
    [app setActivationPolicy:NSApplicationActivationPolicyRegular];
    AreaChairAppDelegate *delegate = [[AreaChairAppDelegate alloc] initWithBinaryPath:binPath];
    app.delegate = delegate;
    [app run];
  }
  return 0;
}
`;

function toBuffer(input, label) {
  if (Buffer.isBuffer(input)) return input;
  if (input instanceof Uint8Array) {
    return Buffer.from(input.buffer, input.byteOffset, input.byteLength);
  }
  throw new TypeError(`${label} must be a Buffer or Uint8Array.`);
}

function escapeXml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function writeFileAtomic(filePath, content, { mode } = {}) {
  const resolved = path.resolve(filePath);
  fs.mkdirSync(path.dirname(resolved), { recursive: true });
  const suffix = crypto.randomBytes(4).toString('hex');
  const tmpPath = `${resolved}.tmp.${process.pid}.${suffix}`;
  const data = Buffer.isBuffer(content) || content instanceof Uint8Array
    ? content
    : Buffer.from(String(content), 'utf8');
  fs.writeFileSync(tmpPath, data);
  if (mode !== undefined && process.platform !== 'win32') {
    fs.chmodSync(tmpPath, mode);
  }
  fs.renameSync(tmpPath, resolved);
  return resolved;
}

function readPngDimensions(buf, contextLabel) {
  if (buf.length < 24 || !buf.subarray(0, 8).equals(PNG_SIGNATURE)) {
    throw new Error(`${contextLabel} does not contain a valid PNG signature.`);
  }
  if (buf.subarray(12, 16).toString('ascii') !== 'IHDR') {
    throw new Error(`${contextLabel} is missing the PNG IHDR header chunk.`);
  }
  const width = buf.readUInt32BE(16);
  const height = buf.readUInt32BE(20);
  if (width === 0 || height === 0) {
    throw new Error(`${contextLabel} has zero PNG dimensions (${width}x${height}).`);
  }
  return { width, height };
}

export function validateIcnsBuffer(input) {
  const buf = toBuffer(input, 'ICNS buffer');
  if (buf.length < 8) {
    throw new Error(`ICNS buffer is truncated (${buf.length} bytes; minimum 8).`);
  }
  const magic = buf.subarray(0, 4).toString('ascii');
  if (magic !== 'icns') {
    throw new Error(`Invalid ICNS magic "${magic}" (expected "icns").`);
  }
  const totalBytes = buf.readUInt32BE(4);
  if (totalBytes !== buf.length) {
    throw new Error(`ICNS length mismatch: header declares ${totalBytes} bytes, buffer has ${buf.length} bytes.`);
  }

  const chunks = [];
  let offset = 8;
  while (offset < buf.length) {
    if (offset + 8 > buf.length) {
      throw new Error(`ICNS chunk header truncated at offset ${offset}.`);
    }
    const type = buf.subarray(offset, offset + 4).toString('ascii');
    const chunkLen = buf.readUInt32BE(offset + 4);
    if (chunkLen < 8 || offset + chunkLen > buf.length) {
      throw new Error(`ICNS chunk "${type}" has invalid length ${chunkLen} at offset ${offset}.`);
    }
    const payload = buf.subarray(offset + 8, offset + chunkLen);
    let width = null;
    let height = null;
    if (Object.prototype.hasOwnProperty.call(ICNS_PNG_DIMENSIONS, type)) {
      const dims = readPngDimensions(payload, `ICNS chunk "${type}"`);
      const expected = ICNS_PNG_DIMENSIONS[type];
      if (dims.width !== expected || dims.height !== expected) {
        throw new Error(
          `ICNS chunk "${type}" PNG dimensions are ${dims.width}x${dims.height} (expected ${expected}x${expected}).`,
        );
      }
      width = dims.width;
      height = dims.height;
    }
    chunks.push({ type, bytes: chunkLen, width, height });
    offset += chunkLen;
  }

  if (chunks.length === 0) {
    throw new Error('ICNS container contains zero chunks.');
  }

  return { ok: true, totalBytes, chunks };
}

export function buildIcnsFromIco(input) {
  const icoBuf = toBuffer(input, 'ICO buffer');
  if (icoBuf.length < 6) {
    throw new Error(`ICO buffer is truncated (${icoBuf.length} bytes; minimum 6).`);
  }
  const reserved = icoBuf.readUInt16LE(0);
  const icoType = icoBuf.readUInt16LE(2);
  const count = icoBuf.readUInt16LE(4);
  if (reserved !== 0 || icoType !== 1 || count === 0 || count > 64) {
    throw new Error(`Invalid ICO header (reserved=${reserved}, type=${icoType}, count=${count}).`);
  }
  const tableEnd = 6 + count * 16;
  if (tableEnd > icoBuf.length) {
    throw new Error(`ICO directory truncated (requires ${tableEnd} bytes, buffer has ${icoBuf.length}).`);
  }

  const chunkMap = new Map();
  for (let i = 0; i < count; i += 1) {
    const entryOffset = 6 + i * 16;
    const bytesInRes = icoBuf.readUInt32LE(entryOffset + 8);
    const imageOffset = icoBuf.readUInt32LE(entryOffset + 12);
    if (bytesInRes === 0 || imageOffset > icoBuf.length || bytesInRes > icoBuf.length - imageOffset) {
      throw new Error(`ICO frame ${i} exceeds buffer bounds (offset=${imageOffset}, size=${bytesInRes}).`);
    }
    const frame = icoBuf.subarray(imageOffset, imageOffset + bytesInRes);
    if (frame.length < 24 || !frame.subarray(0, 8).equals(PNG_SIGNATURE)) {
      continue;
    }
    const dims = readPngDimensions(frame, `ICO frame ${i}`);
    if (dims.width !== dims.height) continue;
    const icnsTypes = ICO_SIZE_TO_ICNS_TYPES[dims.width];
    if (!icnsTypes) continue;
    for (const type of icnsTypes) {
      if (!chunkMap.has(type)) {
        chunkMap.set(type, Buffer.from(frame));
      }
    }
  }

  if (chunkMap.size === 0) {
    throw new Error('No supported PNG frames found inside ICO buffer.');
  }

  const chunkBuffers = [];
  for (const [type, payload] of chunkMap.entries()) {
    const hdr = Buffer.alloc(8);
    hdr.write(type, 0, 4, 'ascii');
    hdr.writeUInt32BE(8 + payload.length, 4);
    chunkBuffers.push(hdr, payload);
  }

  const body = Buffer.concat(chunkBuffers);
  const icnsHeader = Buffer.alloc(8);
  icnsHeader.write('icns', 0, 4, 'ascii');
  icnsHeader.writeUInt32BE(8 + body.length, 4);
  return Buffer.concat([icnsHeader, body]);
}

export function generateInfoPlist({
  version,
  bundleId = 'io.github.kennymcsimpson.areachair',
  executableName = 'AreaChair',
  lsuiElement = false,
} = {}) {
  const safeVersion = escapeXml(version || '0.3.0');
  const safeBundleId = escapeXml(bundleId);
  const safeExecutable = escapeXml(executableName);
  const uiElementTag = lsuiElement ? '<true/>' : '<false/>';

  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>CFBundleDevelopmentRegion</key>
  <string>en</string>
  <key>CFBundleDisplayName</key>
  <string>AreaChair</string>
  <key>CFBundleExecutable</key>
  <string>${safeExecutable}</string>
  <key>CFBundleIconFile</key>
  <string>AreaChair.icns</string>
  <key>CFBundleIdentifier</key>
  <string>${safeBundleId}</string>
  <key>CFBundleInfoDictionaryVersion</key>
  <string>6.0</string>
  <key>CFBundleName</key>
  <string>AreaChair</string>
  <key>CFBundlePackageType</key>
  <string>APPL</string>
  <key>CFBundleShortVersionString</key>
  <string>${safeVersion}</string>
  <key>CFBundleVersion</key>
  <string>${safeVersion}</string>
  <key>LSMinimumSystemVersion</key>
  <string>13.0</string>
  <key>LSUIElement</key>
  ${uiElementTag}
  <key>NSHighResolutionCapable</key>
  <true/>
  <key>NSPrincipalClass</key>
  <string>NSApplication</string>
</dict>
</plist>
`;
}

export function generateMacReadme({ version, arch } = {}) {
  const ver = String(version || '0.3.0');
  const targetArch = String(arch || process.arch);
  return `AreaChair v${ver} for macOS (${targetArch})
========================================

Install AreaChair.app
---------------------
1. Drag AreaChair.app into your Applications folder (/Applications).
2. Double-click AreaChair.app to launch the native menu-bar app and open
   the local 127.0.0.1 Editorial Review Studio.

Single-Agent Quick Start (No Repo Clone or API Key Needed)
----------------------------------------------------------
1. Drop your manuscript (.pdf, .tex, .zip, .docx, .md, or .ipynb) into Studio.
2. Keep Single-Agent Chat selected and click Generate & Copy Review Prompt.
3. Paste the prompt into any Agent chat (Antigravity, Cursor, Claude Code,
   Codex, Windsurf, PI, or ChatGPT/Claude/DeepSeek/Kimi web chat).
4. Terminal agents auto-sync live to 127.0.0.1; web chats render in 1 click
   with Paste from Clipboard & Render.

First-Launch Gatekeeper Note (Ad-Hoc Signed Open-Source Release)
----------------------------------------------------------------
If macOS reports that AreaChair cannot be opened because it is from an
unidentified developer, clear the quarantine attribute once:

  xattr -dr com.apple.quarantine /Applications/AreaChair.app

Or right-click (Control-click) AreaChair.app in Finder and choose Open.

CLI Usage
---------
Invoke the full CLI directly through the app bundle:

  /Applications/AreaChair.app/Contents/MacOS/AreaChair --help
  /Applications/AreaChair.app/Contents/MacOS/AreaChair doctor

If you downloaded the standalone CLI tarball, run:

  ./areachair --help

Optional PDF Extraction Dependency
----------------------------------
AreaChair includes a built-in pure-JS PDF parser. For enhanced layout
extraction on complex academic PDFs, install poppler via Homebrew:

  brew install poppler

Privacy & Local Security
------------------------
AreaChair binds strictly to 127.0.0.1 with an ephemeral fragment token,
sends zero telemetry, and keeps manuscripts local unless you explicitly
configure an external API provider.
`;
}

export function parseArgs(argv) {
  const defaultArch = process.arch === 'arm64' ? 'arm64' : 'x64';
  const opts = {
    arch: defaultArch,
    outDir: path.join(REPO_ROOT, 'dist'),
    skipDmg: false,
    skipTar: false,
    skipVerify: false,
    json: false,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--arch' && argv[i + 1]) {
      opts.arch = argv[i + 1];
      i += 1;
    } else if (arg.startsWith('--arch=')) {
      opts.arch = arg.slice('--arch='.length);
    } else if (arg === '--out-dir' && argv[i + 1]) {
      opts.outDir = path.resolve(argv[i + 1]);
      i += 1;
    } else if (arg.startsWith('--out-dir=')) {
      opts.outDir = path.resolve(arg.slice('--out-dir='.length));
    } else if (arg === '--skip-dmg') {
      opts.skipDmg = true;
    } else if (arg === '--skip-tar') {
      opts.skipTar = true;
    } else if (arg === '--skip-verify') {
      opts.skipVerify = true;
    } else if (arg === '--json') {
      opts.json = true;
    }
  }
  if (!VALID_ARCHES.has(opts.arch)) {
    throw new Error(`Unsupported --arch value "${opts.arch}" (expected "arm64" or "x64").`);
  }
  return opts;
}

function writeSha256File(filePath) {
  const data = fs.readFileSync(filePath);
  const sha256 = crypto.createHash('sha256').update(data).digest('hex');
  const shaPath = `${filePath}.sha256`;
  writeFileAtomic(shaPath, `${sha256}  ${path.basename(filePath)}\n`);
  return { sha256, shaPath, bytes: data.length };
}

function hasClang() {
  try {
    execFileSync('clang', ['--version'], { shell: false, stdio: 'pipe', timeout: 5000 });
    return true;
  } catch {
    return false;
  }
}

export function extractFirstJsonObject(text) {
  if (typeof text !== 'string' || text.length === 0) return null;
  let cursor = 0;
  while (cursor < text.length) {
    const start = text.indexOf('{', cursor);
    if (start < 0) break;
    let depth = 0;
    let inString = false;
    let escaped = false;
    let closed = false;
    for (let i = start; i < text.length; i += 1) {
      const ch = text[i];
      if (inString) {
        if (escaped) escaped = false;
        else if (ch === '\\') escaped = true;
        else if (ch === '"') inString = false;
        continue;
      }
      if (ch === '"') inString = true;
      else if (ch === '{') depth += 1;
      else if (ch === '}') {
        depth -= 1;
        if (depth === 0) {
          closed = true;
          try {
            const parsed = JSON.parse(text.slice(start, i + 1));
            if (parsed && typeof parsed === 'object' && typeof parsed.url === 'string') {
              return parsed;
            }
          } catch {
            // Continue scanning subsequent JSON candidates
          }
          cursor = i + 1;
          break;
        }
      }
    }
    if (!closed) {
      cursor = start + 1;
    }
  }
  return null;
}

async function runHdiutilCreateWithRetry(args, { attempts = 3, delayMs = 2000 } = {}) {
  let lastErr;
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    try {
      execFileSync('hdiutil', args, {
        shell: false,
        stdio: 'pipe',
        timeout: 180_000,
      });
      return;
    } catch (err) {
      lastErr = err;
      if (attempt < attempts) {
        await new Promise((resolve) => setTimeout(resolve, delayMs));
      }
    }
  }
  throw lastErr;
}

async function verifyStudioSmoke(launcherPath, expectedVersion) {
  const child = spawn(launcherPath, ['studio', '--no-open', '--port', '0', '--json'], {
    shell: false,
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  let stdout = '';
  let stderr = '';
  child.stderr.on('data', (chunk) => {
    stderr += chunk.toString('utf8');
  });

  const info = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error(`Timed out waiting for Studio JSON startup. stderr=${stderr.slice(0, 400)}`));
    }, 45_000);
    child.stdout.on('data', (chunk) => {
      stdout += chunk.toString('utf8');
      const parsed = extractFirstJsonObject(stdout);
      if (parsed && typeof parsed.url === 'string' && parsed.url.startsWith('http://127.0.0.1:')) {
        clearTimeout(timer);
        resolve(parsed);
      }
    });
    child.once('error', (err) => {
      clearTimeout(timer);
      reject(err);
    });
    child.once('exit', (code) => {
      clearTimeout(timer);
      reject(new Error(`Studio exited early with code ${code}. stderr=${stderr.slice(0, 400)}`));
    });
  });

  const baseUrl = info.url.split('#')[0].replace(/\/$/, '');
  try {
    const endpoints = ['/', '/api/health', '/favicon.svg'];
    const results = {};
    for (const ep of endpoints) {
      const res = await fetch(`${baseUrl}${ep}`);
      const body = await res.text();
      if (res.status !== 200) {
        throw new Error(`Studio GET ${ep} returned HTTP ${res.status}`);
      }
      if (ep === '/api/health') {
        const health = JSON.parse(body);
        if (health.ok !== true) {
          throw new Error(`Studio /api/health returned ok=${health.ok}`);
        }
        if (health.version && !String(health.version).includes(expectedVersion)) {
          throw new Error(`Studio /api/health version "${health.version}" did not match "${expectedVersion}"`);
        }
      }
      results[ep] = { status: res.status, bytes: Buffer.byteLength(body, 'utf8') };
    }
    return { ok: true, port: info.port ?? null, endpoints: results };
  } finally {
    const exited = new Promise((resolve) => {
      if (child.exitCode !== null || child.signalCode !== null) {
        resolve();
        return;
      }
      const killTimer = setTimeout(() => {
        try {
          child.kill('SIGKILL');
        } catch {
          // Ignore already exited process
        }
      }, 5000);
      child.once('exit', () => {
        clearTimeout(killTimer);
        resolve();
      });
      try {
        child.kill('SIGTERM');
      } catch {
        clearTimeout(killTimer);
        resolve();
      }
    });
    await exited;
  }
}

async function verifyAppBundle(appLauncherPath, expectedVersion) {
  const versionOut = execFileSync(appLauncherPath, ['--version'], {
    shell: false,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    timeout: 45_000,
  }).trim();
  if (!versionOut.includes(expectedVersion)) {
    throw new Error(`App --version "${versionOut}" did not contain "${expectedVersion}".`);
  }

  const doctorRaw = execFileSync(appLauncherPath, ['doctor', '--json'], {
    shell: false,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    timeout: 45_000,
  });
  const doctorJson = JSON.parse(doctorRaw);
  if (!doctorJson || doctorJson.ok !== true) {
    throw new Error(`App doctor --json returned ok=${doctorJson?.ok}`);
  }

  const agentsRaw = execFileSync(appLauncherPath, ['agents', '--json'], {
    shell: false,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    timeout: 45_000,
  });
  const agentsJson = JSON.parse(agentsRaw);
  if (!agentsJson || agentsJson.ok !== true) {
    throw new Error(`App agents --json returned ok=${agentsJson?.ok}`);
  }

  const studio = await verifyStudioSmoke(appLauncherPath, expectedVersion);
  return {
    ok: true,
    versionOut,
    doctorVenueCount: doctorJson.registry?.venueCount ?? null,
    studio,
  };
}

function signMacPath(targetPath, identity, { entitlementsPath = null } = {}) {
  const args = ['--force'];
  if (identity !== '-') {
    args.push('--options', 'runtime', '--timestamp');
    if (entitlementsPath) {
      if (!fs.existsSync(entitlementsPath)) {
        throw new Error(`Missing macOS entitlements plist for Hardened Runtime signing: ${entitlementsPath}`);
      }
      args.push('--entitlements', entitlementsPath);
    }
  }
  args.push('--sign', identity, targetPath);
  execFileSync('codesign', args, {
    shell: false,
    stdio: 'pipe',
    timeout: 120_000,
  });
}

async function main() {
  if (process.platform !== 'darwin') {
    process.stderr.write('build-mac.mjs must be run on macOS (or via GitHub Actions release.yml).\n');
    process.exit(2);
  }

  const opts = parseArgs(process.argv.slice(2));
  if (opts.arch !== process.arch) {
    process.stderr.write(
      `build-mac.mjs architecture mismatch: requested --arch ${opts.arch} on ${process.arch} host.\n`,
    );
    process.exit(2);
  }

  const pkg = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'package.json'), 'utf8'));
  const version = String(pkg.version || '0.3.0');
  const identity = (process.env.APPLE_CODESIGN_IDENTITY || '-').trim() || '-';
  const entitlementsPath = path.join(REPO_ROOT, 'assets', 'macos-entitlements.plist');

  const stageDir = fs.mkdtempSync(path.join(os.tmpdir(), 'areachair-mac-build-'));
  const seaBinPath = path.join(stageDir, 'areachair-bin');

  // 1. Build standalone macOS SEA binary (skips verify here; we verify the .app launcher below)
  execFileSync(
    process.execPath,
    [path.join(REPO_ROOT, 'scripts', 'build-exe.mjs'), '--out', seaBinPath, '--skip-verify'],
    {
      shell: false,
      stdio: 'pipe',
      timeout: 180_000,
      env: process.env,
    },
  );
  fs.chmodSync(seaBinPath, 0o755);

  // 2. Construct AreaChair.app bundle
  const appDir = path.join(stageDir, 'AreaChair.app');
  const contentsDir = path.join(appDir, 'Contents');
  const macosDir = path.join(contentsDir, 'MacOS');
  const resourcesDir = path.join(contentsDir, 'Resources');
  fs.mkdirSync(macosDir, { recursive: true });
  fs.mkdirSync(resourcesDir, { recursive: true });

  const innerBinPath = path.join(macosDir, 'areachair-bin');
  fs.copyFileSync(seaBinPath, innerBinPath);
  fs.chmodSync(innerBinPath, 0o755);

  const launcherPath = path.join(macosDir, 'AreaChair');
  let launcherMode = 'sea-direct-fallback';
  let lsuiElement = true;

  if (hasClang()) {
    const launcherMPath = path.join(stageDir, 'launcher.m');
    fs.writeFileSync(launcherMPath, MACOS_LAUNCHER_OBJC_SOURCE, 'utf8');
    const cSafeVersion = version.replace(/[^A-Za-z0-9._+-]/g, '');
    execFileSync(
      'clang',
      [
        '-fobjc-arc',
        '-O2',
        '-mmacosx-version-min=13.0',
        `-DAREACHAIR_VERSION="${cSafeVersion}"`,
        '-framework',
        'Cocoa',
        '-o',
        launcherPath,
        launcherMPath,
      ],
      {
        shell: false,
        stdio: 'pipe',
        timeout: 60_000,
      },
    );
    fs.chmodSync(launcherPath, 0o755);
    launcherMode = 'objc-cocoa';
    lsuiElement = false;
  } else {
    fs.copyFileSync(seaBinPath, launcherPath);
    fs.chmodSync(launcherPath, 0o755);
  }

  // Copy/generate & validate Retina .icns
  const icnsSrcPath = path.join(REPO_ROOT, 'assets', 'areachair.icns');
  const icoSrcPath = path.join(REPO_ROOT, 'assets', 'areachair.ico');
  const icnsBuf = fs.existsSync(icnsSrcPath)
    ? fs.readFileSync(icnsSrcPath)
    : buildIcnsFromIco(fs.readFileSync(icoSrcPath));
  const icnsValidation = validateIcnsBuffer(icnsBuf);
  fs.writeFileSync(path.join(resourcesDir, 'AreaChair.icns'), icnsBuf);

  fs.writeFileSync(
    path.join(contentsDir, 'Info.plist'),
    generateInfoPlist({ version, lsuiElement }),
    'utf8',
  );

  // Code-sign strictly inside-out (no --deep on sign so inner entitlements are preserved)
  signMacPath(innerBinPath, identity, { entitlementsPath });
  if (launcherMode === 'objc-cocoa') {
    signMacPath(launcherPath, identity);
  } else {
    signMacPath(launcherPath, identity, { entitlementsPath });
  }
  signMacPath(appDir, identity);
  execFileSync('codesign', ['--verify', '--deep', '--strict', appDir], {
    shell: false,
    stdio: 'pipe',
    timeout: 60_000,
  });

  // 3. Verify built .app launcher (CLI passthrough + live Studio HTTP smoke)
  const verification = opts.skipVerify
    ? { skipped: true }
    : await verifyAppBundle(launcherPath, version);

  fs.mkdirSync(opts.outDir, { recursive: true });
  const macReadme = generateMacReadme({ version, arch: opts.arch });
  const artifacts = {};

  // 4. Package standalone CLI tarball (suppress macOS AppleDouble ._* metadata)
  if (!opts.skipTar) {
    const tarStageDir = path.join(stageDir, 'tar-stage');
    fs.mkdirSync(tarStageDir, { recursive: true });
    const cliOut = path.join(tarStageDir, 'areachair');
    fs.copyFileSync(seaBinPath, cliOut);
    fs.chmodSync(cliOut, 0o755);
    fs.writeFileSync(path.join(tarStageDir, 'README-macOS.txt'), macReadme, 'utf8');

    const tarPath = path.join(opts.outDir, `AreaChair-macos-${opts.arch}.tar.gz`);
    execFileSync('tar', ['-czf', tarPath, '-C', tarStageDir, 'areachair', 'README-macOS.txt'], {
      shell: false,
      stdio: 'pipe',
      timeout: 120_000,
      env: {
        ...process.env,
        COPYFILE_DISABLE: '1',
      },
    });
    const tarMeta = writeSha256File(tarPath);
    artifacts.tarball = { path: tarPath, ...tarMeta };
  }

  // 5. Package drag-to-Applications DMG (retry hdiutil create on transient CI busy errors)
  if (!opts.skipDmg) {
    const dmgStageDir = path.join(stageDir, 'dmg-stage');
    fs.mkdirSync(dmgStageDir, { recursive: true });
    execFileSync('ditto', [appDir, path.join(dmgStageDir, 'AreaChair.app')], {
      shell: false,
      stdio: 'pipe',
      timeout: 120_000,
    });
    fs.symlinkSync('/Applications', path.join(dmgStageDir, 'Applications'));
    fs.writeFileSync(path.join(dmgStageDir, 'README-macOS.txt'), macReadme, 'utf8');

    const dmgPath = path.join(opts.outDir, `AreaChair-macos-${opts.arch}.dmg`);
    await runHdiutilCreateWithRetry(
      ['create', '-volname', 'AreaChair', '-srcfolder', dmgStageDir, '-ov', '-format', 'UDZO', dmgPath],
    );
    await runHdiutilCreateWithRetry(['verify', dmgPath]);
    const dmgMeta = writeSha256File(dmgPath);
    artifacts.dmg = { path: dmgPath, ...dmgMeta };
  }

  const summary = {
    ok: true,
    version,
    arch: opts.arch,
    launcherMode,
    codesignIdentity: identity,
    icnsChunks: icnsValidation.chunks.length,
    verification,
    artifacts,
  };

  if (opts.json) {
    process.stdout.write(`${JSON.stringify(summary, null, 2)}\n`);
  } else {
    process.stdout.write(`[build-mac] Built AreaChair.app v${version} (${opts.arch}, launcher=${launcherMode}, sign=${identity})\n`);
    process.stdout.write(`[build-mac] Validated ICNS (${icnsValidation.chunks.length} chunks, ${icnsValidation.totalBytes} bytes)\n`);
    if (artifacts.tarball) {
      const mb = (artifacts.tarball.bytes / (1024 * 1024)).toFixed(2);
      process.stdout.write(`[build-mac] Tarball: ${artifacts.tarball.path} (${mb} MiB, sha256=${artifacts.tarball.sha256.slice(0, 16)})\n`);
    }
    if (artifacts.dmg) {
      const mb = (artifacts.dmg.bytes / (1024 * 1024)).toFixed(2);
      process.stdout.write(`[build-mac] DMG: ${artifacts.dmg.path} (${mb} MiB, sha256=${artifacts.dmg.sha256.slice(0, 16)})\n`);
    }
    if (opts.skipVerify) {
      process.stdout.write('[build-mac] Verification: SKIPPED (--skip-verify)\n');
    } else {
      process.stdout.write(`[build-mac] Verified: ${verification.versionOut} | doctor OK (${verification.doctorVenueCount} venues) | Studio HTTP 200 OK\n`);
    }
  }
}

function isDirectCliInvocation(metaUrl) {
  if (!process.argv[1]) return false;
  const realpathFn = typeof fs.realpathSync.native === 'function' ? fs.realpathSync.native : fs.realpathSync;
  try {
    return realpathFn(fileURLToPath(metaUrl)) === realpathFn(path.resolve(process.argv[1]));
  } catch {
    return metaUrl === pathToFileURL(path.resolve(process.argv[1])).href;
  }
}

if (isDirectCliInvocation(import.meta.url)) {
  main().catch((err) => {
    process.stderr.write(`[build-mac] FAIL: ${err && err.stack ? err.stack : String(err)}\n`);
    process.exit(1);
  });
}
