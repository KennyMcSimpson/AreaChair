import { ingestManuscript } from '../core/ingest.mjs';
import { getVenue } from '../core/registry.mjs';
import { matchVenues } from '../core/venue-matcher.mjs';
import { runTier0Preflight } from '../tier0/preflight.mjs';
import { runApiRoundtable } from '../roundtable/orchestrator.mjs';
import { scanDeAi } from '../coach/deai-scanner.mjs';
import { buildRewritePlan } from '../coach/deai-protocol.mjs';
import { analyzeStorytelling } from '../coach/story-coach.mjs';
import { buildRevisionPlan } from '../coach/revision-planner.mjs';
import { simulateRebuttal } from '../coach/rebuttal-sim.mjs';

const ML_ICLR_TEX = String.raw`\documentclass{article}
\usepackage{amsmath,amssymb,booktabs,graphicx,hyperref}
\title{Spectral-Gated Sparse Routing for Long-Context Representation Learning}
\author{Anonymous Authors}
\begin{document}
\maketitle

\begin{abstract}
In recent years, rapid advancements in transformer-based representation learning have reshaped the evolving landscape of long-context modeling, playing a pivotal role in modern machine learning benchmarks. We delve into the intricate challenges of quadratic attention memory scaling and introduce SpectralGate, a holistic framework that seamlessly integrates low-rank spectral filtering with dynamic top-$k$ token routing, thereby fostering superior performance and underscoring its transformative potential across diverse sequence regimes. Standing as a testament to meticulous architectural design, it is worth noting that SpectralGate bridges the gap between dense attention expressivity and linear-time efficiency --- paving the way for scalable foundation models on 64K-token benchmarks --- while opening new avenues for downstream deployment. Across LongBench and Scrolls, SpectralGate improves macro accuracy by 3.4 points over FlashAttention-2 and reduces peak KV-cache memory by 41.2\% at 32K context length.
\end{abstract}

\section{Introduction}
Long-context sequence modeling on 32K to 128K tokens faces a sharp memory-bandwidth wall: storing full key-value states for a 7B transformer at batch size 8 consumes 48.6 GB of device memory, exceeding single-GPU HBM budgets and forcing aggressive context truncation \cite{vaswani2017attention,dao2023flashattention2}. While sparse routing architectures such as Reformer \cite{kitaev2020reformer} and Longformer \cite{beltagy2020longformer} reduce theoretical asymptotic complexity, existing fixed-window and locality-sensitive hashing schemes suffer severe recall collapse on needle-in-a-haystack retrieval when relevant evidence spans non-adjacent discourse boundaries.

In this paper, we propose SpectralGate, a learned spectral routing layer that projects key blocks onto a compact frequency basis before selecting active attention clusters. Our core insight is that semantic retrieval cues concentrate in low-frequency token-group energy modes, whereas local syntactic transitions reside in high-frequency bands that can be summarized via sliding windows. Furthermore, we evaluate SpectralGate across seven long-context benchmarks against strong baselines including FlashAttention-2 \cite{dao2023flashattention2}, Mamba \cite{gu2023mamba}, StreamingLLM \cite{xiao2023streamingllm}, and RingAttention \cite{liu2023ringattention}. Our contributions are threefold:
\begin{itemize}
\item We formulate a differentiable spectral energy score (Section~\ref{sec:method}) that ranks KV blocks in $O(L \log L)$ time with 1.8\% parameter cost.
\item We design a hardware-aligned block-sparse kernel that sustains 74\% of dense tensor-core throughput at 32K sequence length (Section~\ref{sec:eval}).
\item We provide an anonymous replication repository and training scripts at \url{https://anonymous.4open.science/r/spectralgate-iclr} together with a failure-mode analysis on multi-hop arithmetic reasoning (Section~\ref{sec:limitations}).
\end{itemize}

\section{Related Work}
\label{sec:related}
Efficient long-context modeling divides into three structural axes: hardware-exact IO-aware attention, fixed-pattern sparsity, and recurrent state-space compression. FlashAttention-2 \cite{dao2023flashattention2} eliminates materialization of the $L \times L$ attention matrix in HBM yet preserves $O(L^2)$ compute and $O(L)$ KV cache storage. Sliding-window and sink-token methods such as Longformer \cite{beltagy2020longformer} and StreamingLLM \cite{xiao2023streamingllm} cap KV memory at a constant window, but discard mid-document entities needed for multi-document QA. State-space models including Mamba \cite{gu2023mamba} compress history into fixed-size recurrent states, exhibiting strong throughput while trailing attention on exact associative recall. Unlike fixed-pattern sparsity or pure state-space compression, SpectralGate retains exact token-level attention over dynamically retrieved spectral clusters.

\section{Method: Spectral-Gated Block Routing}
\label{sec:method}
Given an input sequence $X \in \mathbb{R}^{L \times d}$, we partition keys $K$ and values $V$ into contiguous blocks $B_1, \dots, B_M$ of size $b = 64$. For each block $B_m$, we compute a discrete cosine projection $\Phi(B_m) \in \mathbb{R}^{r \times d}$ keeping the lowest $r = 8$ spectral modes. A query $q_t$ scores block relevance via an energy-weighted inner product:
\begin{equation}
\label{eq:routing}
s(q_t, B_m) = \frac{1}{\sqrt{d}} \sum_{j=1}^{r} w_j \, \langle q_t, \Phi_j(B_m) \rangle,
\end{equation}
where learnable weights $w \in \mathbb{R}^{r}_{+}$ are normalized by a softmax temperature $\tau = 0.25$. Each query attends to its local sliding window of 512 tokens plus the top $k = 16$ remote blocks selected by Equation~\eqref{eq:routing}. During training, we apply a straight-through Gumbel-TopK estimator so routing weights receive smooth gradients without materializing full attention scores. To prevent router collapse onto sink blocks, we add an entropy regularization term $\lambda_{\text{ent}} \mathcal{H}(p_t)$ with $\lambda_{\text{ent}} = 0.02$.

\section{Experimental Evaluation}
\label{sec:eval}
We continue-pretrain a 7B Llama-family backbone on 12B long-context tokens using identical optimizer schedules (AdamW, cosine decay from $2 \times 10^{-5}$, global batch 1M tokens) across all compared baselines. Table~\ref{tab:main} summarizes accuracy and KV-cache footprint on LongBench, Scrolls, and 32K Needle-in-a-Haystack retrieval.

\begin{table}[t]
\centering
\caption{Main comparison at 32K context length against dense, sparse, and state-space baselines on identical 7B backbones and compute budgets.}
\label{tab:main}
\begin{tabular}{lcccc}
\toprule
Method & LongBench & Scrolls & 32K Needle & KV Mem (GB) \\
\midrule
FlashAttention-2 \cite{dao2023flashattention2} & 46.8 & 38.4 & 96.2 & 48.6 \\
StreamingLLM \cite{xiao2023streamingllm} & 39.1 & 31.7 & 54.0 & 19.2 \\
Mamba-7B \cite{gu2023mamba} & 43.5 & 35.9 & 78.5 & 16.4 \\
RingAttention \cite{liu2023ringattention} & 46.7 & 38.2 & 95.8 & 48.6 \\
SpectralGate (Ours) & 50.2 & 41.1 & 95.4 & 28.6 \\
\bottomrule
\end{tabular}
\end{table}

SpectralGate achieves 50.2 macro accuracy on LongBench (+3.4 over FlashAttention-2) and 41.1 on Scrolls (+2.7) while lowering KV memory from 48.6 GB to 28.6 GB (41.2\% reduction). On 32K Needle retrieval, SpectralGate recovers 95.4\% accuracy within 0.8 points of full dense attention and 16.9 points ahead of Mamba-7B. End-to-end decoding latency at 32K context improves by 1.62x compared to FlashAttention-2 on a single A100-80GB GPU.

\begin{figure}[t]
\centering
\caption{Throughput and KV memory scaling from 4K to 64K tokens comparing SpectralGate against FlashAttention-2 and StreamingLLM.}
\label{fig:scaling}
\end{figure}

Figure~\ref{fig:scaling} illustrates that throughput gains widen beyond 16K tokens because spectral projection cost scales linearly in $M = L/64$ while dense attention memory traffic grows quadratically. All main training runs used a fixed compute budget of 64 A100 GPU-hours per method to preserve baseline fairness.

\section{Limitations and Scope Boundaries}
\label{sec:limitations}
SpectralGate has three concrete limitations. First, on synthetic multi-hop pointer-chasing tasks where critical keys occupy single isolated tokens with flat spectral profiles, top-$k$ block routing drops 6.3\% accuracy relative to full attention when $k < 16$. Second, our block size $b = 64$ and spectral rank $r = 8$ were tuned on English technical documents; dense code repositories with short identifier jumps may require smaller block granularities. Third, the current evaluation reports single-run checkpoints at 7B scale due to compute constraints and has not yet verified behavior above 64K context or on multimodal token streams. We release our anonymized source code and scripts for reproducibility.

\section{Conclusion}
We presented SpectralGate, a spectral-gated sparse routing layer that pairs low-frequency block projection with exact top-$k$ attention. On 7B long-context benchmarks up to 32K tokens, SpectralGate cuts KV memory by 41.2\% and improves decoding throughput by 1.62x while matching dense retrieval within 0.8 points. Addressing isolated single-token pointer retrieval remains our primary technical next step.
\end{document}
`;

const ML_ICLR_BIB = String.raw`@inproceedings{vaswani2017attention,
  title={Attention is All You Need},
  author={Vaswani, Ashish and Shazeer, Noam and Parmar, Niki and Uszkoreit, Jakob and Jones, Llion and Gomez, Aidan N and Kaiser, Lukasz and Polosukhin, Illia},
  booktitle={NeurIPS},
  year={2017}
}
@inproceedings{dao2023flashattention2,
  title={FlashAttention-2: Faster Attention with Better Parallelism and Work Partitioning},
  author={Dao, Tri},
  booktitle={ICLR},
  year={2024}
}
@inproceedings{kitaev2020reformer,
  title={Reformer: The Efficient Transformer},
  author={Kitaev, Nikita and Kaiser, Lukasz and Levskaya, Anselm},
  booktitle={ICLR},
  year={2020}
}
@article{beltagy2020longformer,
  title={Longformer: The Long-Document Transformer},
  author={Beltagy, Iz and Peters, Matthew E and Cohan, Arman},
  journal={arXiv preprint arXiv:2004.05150},
  year={2020}
}
@article{gu2023mamba,
  title={Mamba: Linear-Time Sequence Modeling with Selective State Spaces},
  author={Gu, Albert and Dao, Tri},
  journal={arXiv preprint arXiv:2312.00752},
  year={2023}
}
@inproceedings{xiao2023streamingllm,
  title={Efficient Streaming Language Models with Attention Sinks},
  author={Xiao, Guangxuan and Tian, Yuandong and Chen, Beidi and Han, Song and Lewis, Mike},
  booktitle={ICLR},
  year={2024}
}
@inproceedings{liu2023ringattention,
  title={Ring Attention with Blockwise Transformers for Near-Infinite Context},
  author={Liu, Hao and Zaharia, Matei and Abbeel, Pieter},
  booktitle={ICLR},
  year={2024}
}
`;

const SYS_OSDI_TEX = String.raw`\documentclass{article}
\usepackage{amsmath,booktabs,graphicx}
\title{FlashRing: Lock-Free NVMe Block Scheduling for High-Throughput Kernel Storage}
\author{Anonymous Authors}
\begin{document}
\maketitle

\begin{abstract}
Modern NVMe solid-state drives expose millions of IOPS across dozens of hardware submission queues, yet legacy OS page-cache locks serialize concurrent block allocation on multi-socket servers. We present FlashRing, a kernel-bypass storage engine that combines per-core ring buffers with epoch-based extent reclamation to coordinate NVMe write scheduling without global mutexes. FlashRing completely eliminates all I/O stalls and always outperforms existing storage engines across every concurrency regime. On synthetic 4KB random-write microbenchmarks using a 32-core FIO generator against a RAM-backed NVMe simulator, FlashRing reaches 4.8M IOPS and 19.2 GB/s sequential bandwidth.
\end{abstract}

\section{Introduction}
High-density NVMe storage servers now pack 8 to 16 PCIe Gen5 drives per chassis, pushing aggregate raw device throughput past 90 GB/s \cite{axboe2019iouring,lee2015f2fs}. Traditional operating system file systems serialize extent allocation and journal commit metadata behind shared spinlocks, leaving up to 62\% of host CPU cycles blocked in kernel contention when 64 worker threads issue parallel 4KB writes.

We build FlashRing, a user-space storage engine designed around lock-free per-core ring queues and partitioned extent maps. Each core owns a dedicated NVMe submission queue and writes append-only extent records into pre-allocated slab arenas. An asynchronous compactor reclaims stale slabs once an epoch counter advances across active cores. Our design delivers clean modular abstractions for extent placement, slab recycling, and crash recovery checkpoints.

\section{Background and Storage Architecture}
\label{sec:background}
Conventional storage stacks route application I/O through the Virtual File System layer, page cache radix trees, and generic block request schedulers \cite{lee2015f2fs,dong2021rocksdb}. Under multi-core write bursts, cross-socket cache-line bouncing on shared inode locks dominates host execution time. Recent user-space frameworks such as SPDK \cite{yang2017spdk} and io\_uring \cite{axboe2019iouring} bypass interrupt paths by polling completion queues directly from user threads. However, applications still require an extent allocator and crash-consistent metadata log above raw block namespaces.

\section{FlashRing Design and Implementation}
\label{sec:design}
FlashRing comprises 6,400 lines of C++20 organized into three layers:
\begin{enumerate}
\item \textbf{Core-Local Submission Rings}: Each worker thread appends fixed 64-byte write descriptors to an aligned SPSC ring mapped directly to an NVMe hardware queue pair.
\item \textbf{Partitioned Extent Directory}: Logical block addresses are hashed into 256 lock-free shard tables backed by atomic compare-and-swap pointers so reads never block writers.
\item \textbf{Epoch Slab Reclamation}: Deleted extents are tagged with the current global epoch $e_t$ and recycled in batches once all worker cores pass epoch $e_t + 1$, avoiding read-copy-update pointer hazards during crash recovery.
\end{enumerate}

To support crash recovery, FlashRing writes a 4KB CRC32-protected checkpoint header at the tail of every 16MB slab. On restart, a parallel scanner rebuilds the shard directory by sorting slab timestamps and replaying uncommitted descriptors in 180 ms for a 100GB namespace.

\section{Evaluation}
\label{sec:eval}
We evaluate FlashRing on a dual-socket 32-core server equipped with 256GB DRAM and a RAM-backed NVMe block emulator configured with 16 virtual queue pairs. All tests drive synthetic FIO-style uniform random 4KB reads, uniform random 4KB writes, and 128KB sequential writes across 1 to 32 threads.

\begin{table}[t]
\centering
\caption{Synthetic microbenchmark throughput of FlashRing across 1 to 32 worker threads on the RAM-backed NVMe simulator.}
\label{tab:fio}
\begin{tabular}{lccc}
\toprule
Thread Count & 4KB Rand Read (M IOPS) & 4KB Rand Write (M IOPS) & 128KB Seq Write (GB/s) \\
\midrule
1 Thread & 0.42 & 0.31 & 3.1 \\
8 Threads & 2.65 & 1.94 & 12.4 \\
16 Threads & 4.30 & 3.45 & 16.8 \\
32 Threads & 6.12 & 4.80 & 19.2 \\
\bottomrule
\end{tabular}
\end{table}

Table~\ref{tab:fio} reports raw throughput scaling from 1 to 32 threads. At 32 threads, FlashRing achieves 6.12M random read IOPS, 4.80M random write IOPS, and 19.2 GB/s sequential write throughput. Because each worker thread pins its own NVMe queue pair, lock contention stays near zero as thread count increases.

\begin{figure}[t]
\centering
\caption{Throughput scaling curve of FlashRing under synthetic 4KB random read and write microbenchmarks.}
\label{fig:iops}
\end{figure}

Figure~\ref{fig:iops} plots linear IOPS scaling up to 16 cores and near-linear scaling to 32 cores where PCIe emulation bandwidth saturates. Crash recovery reconstruction takes 180 ms for 100GB of synthetic uniform slabs.

\section{Conclusion}
We presented FlashRing, a lock-free NVMe storage engine using per-core ring buffers, partitioned extent directories, and epoch-based slab reclamation. One practical drawback is additional DRAM memory cost for per-core shadow slabs, representing a deliberate capacity trade-off. Our microbenchmarks confirm multi-million IOPS scaling on multi-core hosts, providing a foundation for next-generation high-throughput kernel storage engines.
\end{document}
`;

const SYS_OSDI_BIB = String.raw`@inproceedings{axboe2019iouring,
  title={Efficient IO with io\_uring},
  author={Axboe, Jens},
  booktitle={Linux Plumbers Conference},
  year={2019}
}
@inproceedings{lee2015f2fs,
  title={F2FS: A New File System for Flash Storage},
  author={Lee, Changman and Sim, Dongho and Hwang, Joo-Young and Cho, Sangyeun},
  booktitle={USENIX FAST},
  year={2015}
}
@inproceedings{yang2017spdk,
  title={SPDK: A Development Kit to Build High Performance Storage Applications},
  author={Yang, Ziye and Harris, James R and Walker, Benjamin and Verkamp, Daniel and Liu, Changpeng and Chang, Cunyin and Cao, Gang and Stern, Jonathan and Verma, Vishal and Paul, Luse E},
  booktitle={IEEE CloudCom},
  year={2017}
}
@inproceedings{dong2021rocksdb,
  title={RocksDB: Evolution of Development Priorities in a Key-Value Store Serving Large-Scale Applications},
  author={Dong, Siying and Kryczka, Andrew and Jin, Yanqin and Stumm, Michael},
  booktitle={ACM Transactions on Storage},
  year={2021}
}
`;

const SEC_SP_TEX = String.raw`\documentclass[conference]{IEEEtran}
\usepackage{amsmath,amssymb,booktabs,graphicx,hyperref}
\title{EnclaveShield: Randomized Cache Partitioning Against Microarchitectural Timing Side-Channels}
\author{Anonymous Authors}
\begin{document}
\maketitle

\begin{abstract}
Hardware trusted execution environments such as Intel SGX protect enclave memory confidentiality against privileged software, yet shared last-level cache timing side-channels continue to leak cryptographic signing keys within milliseconds. We present EnclaveShield, a lightweight cache-coloring and dynamic set-remapping defense integrated into enclave runtime allocators to disrupt Prime+Probe and Flush+Reload cache-timing exploits. Our prototype protects OpenSSL RSA-2048 and ECDSA signing enclaves with 4.7\% median execution slowdown while lowering mutual information leakage below 0.03 bits per trace across 10,000 observations. The prototype implementation and evaluation harness are publicly hosted at \url{https://github.com/sec-lab-demo/enclaveshield-sgx}.
\end{abstract}

\section{Introduction}
Microarchitectural side-channel vulnerabilities undermine the core isolation promise of trusted execution environments (TEEs) including Intel SGX and AMD SEV \cite{kocher2019spectre,yarom2014flush,liu2015llc}. Even when enclave pages are encrypted in DRAM, shared L1 and last-level cache (LLC) sets expose fine-grained memory access patterns that allow co-resident spy processes to recover private RSA exponents, AES T-table indices, and TLS session tickets.

Existing defenses force a painful dilemma between security and deployability. Static cache-way partitioning (Intel CAT) provides only 11 to 16 coarse classes of service, exhausting hardware slots on multi-tenant cloud nodes \cite{gruss2017strong}. Oblivious RAM compilers hide access patterns completely but impose 8x to 25x slowdown on cryptographic and database workloads \cite{stefanov2018pathoram}. We introduce EnclaveShield, a dynamic epoch-based set-remapping runtime that periodically migrates hot enclave cache lines across randomized LLC color pools using non-temporal prefetch masking.

\section{System Overview and Cache Remapping Design}
\label{sec:design}
EnclaveShield interposes on enclave heap allocation and sensitive cryptographic buffers via a 1,900-line C runtime shim. Memory pages are grouped into $C = 16$ disjoint LLC color pools determined by physical address bits 12 through 15. Every $T = 200\,\mu\text{s}$ epoch, a hardware-random permutation $\pi_e \in S_{16}$ reassigns active buffer blocks to freshly scrubbed color pools and issues batched CLFLUSH barriers over retired lines:
\begin{equation}
\label{eq:remap}
\text{Pool}_{e+1}(b) = \pi_e\bigl(\text{Pool}_e(b) \oplus H(k_e \parallel b)\bigr),
\end{equation}
where $k_e$ is drawn from RDRAND at enclave boot and rotated via SHA-256 chaining on each epoch boundary. Because migration occurs asynchronously on a shadow shadow-copy buffer before atomic pointer swap, signing routines experience bounded stalls during remapping.

\section{Implementation and Security Evaluation}
\label{sec:eval}
We evaluate EnclaveShield on an Intel Xeon E-2288G processor with SGX2 enabled against two standard cache-timing exploits: Prime+Probe on LLC sets \cite{liu2015llc} and Flush+Reload on shared library pages \cite{yarom2014flush}. We measure key-bit recovery accuracy, Shannon mutual information leakage, and cryptographic signing slowdown across OpenSSL 3.0 RSA-2048, ECDSA P-256, and AES-GCM.

\begin{table}[t]
\centering
\caption{Key-bit recovery accuracy and execution slowdown comparing unprotected SGX, static CAT partitioning, and EnclaveShield across 10,000 non-adaptive traces.}
\label{tab:sec}
\begin{tabular}{lccc}
\toprule
Defense & Prime+Probe Bit Acc. & Flush+Reload Bit Acc. & Median Slowdown \\
\midrule
Unprotected SGX & 98.4\% & 99.1\% & 1.00x \\
Static Intel CAT & 58.2\% & 52.6\% & 1.11x \\
EnclaveShield (Ours) & 50.4\% & 50.1\% & 1.05x \\
\bottomrule
\end{tabular}
\end{table}

As shown in Table~\ref{tab:sec}, EnclaveShield reduces Prime+Probe bit-recovery accuracy from 98.4\% down to 50.4\% (indistinguishable from random guessing) and Flush+Reload accuracy from 99.1\% to 50.1\% while incurring only 4.7\% median signing slowdown (1.05x) compared to 11.0\% for static CAT. On synthetic cryptographic loop benchmarks, memory bandwidth overhead stays below 6.2\%.

\begin{figure}[t]
\centering
\caption{Mutual information leakage (bits per trace) as remapping epoch interval varies from 50 microseconds to 2 milliseconds.}
\label{fig:leakage}
\end{figure}

Figure~\ref{fig:leakage} shows that epochs shorter than 250 microseconds suppress observable cache-set correlation below 0.03 bits per trace across our baseline spy scripts. Our full repository is available at \url{https://github.com/sec-lab-demo/enclaveshield-sgx} for reproduction.

\section{Limitations and Future Work}
\label{sec:limitations}
EnclaveShield focuses on last-level cache timing channels and does not protect against power analysis, electromagnetic emanations, or simultaneous multithreading (SMT) port contention when hyperthreading remains enabled. Furthermore, our current evaluation executes synthetic cryptographic loops rather than full multi-tenant TLS server deployments, and tests only fixed-epoch spy scripts rather than synchronization-aware evasions.

\section{Conclusion}
We introduced EnclaveShield, a dynamic cache-coloring runtime that disrupts LLC Prime+Probe and Flush+Reload timing channels inside hardware enclaves with 4.7\% median overhead. Future work will extend randomized remapping to page-table walks and evaluate multi-tenant cloud services.
\end{document}
`;

const SEC_SP_BIB = String.raw`@inproceedings{kocher2019spectre,
  title={Spectre Attacks: Exploiting Speculative Execution},
  author={Kocher, Paul and Horn, Jann and Fogh, Anders and Genkin, Daniel and Gruss, Daniel and Haas, Werner and Hamburg, Mike and Lipp, Moritz and Mangard, Stefan and Prescher, Thomas and Schwarz, Michael and Yarom, Yuval},
  booktitle={IEEE Symposium on Security and Privacy (S\&P)},
  year={2019}
}
@inproceedings{yarom2014flush,
  title={FLUSH+RELOAD: A High Resolution, Low Noise, L3 Cache Side-Channel Attack},
  author={Yarom, Yuval and Falkner, Katrina},
  booktitle={USENIX Security Symposium},
  year={2014}
}
@inproceedings{liu2015llc,
  title={Last-Level Cache Side-Channel Attacks are Practical},
  author={Liu, Fangfei and Yarom, Yuval and Ge, Qian and Heiser, Gernot and Lee, Ruby B},
  booktitle={IEEE Symposium on Security and Privacy (S\&P)},
  year={2015}
}
@inproceedings{gruss2017strong,
  title={Strong and Efficient Cache Side-Channel Protection using Hardware Transactional Memory},
  author={Gruss, Daniel and Lettner, Julian and Schuster, Felix and Ohrimenko, Olya and Haller, Istvan and Costa, Manuel},
  booktitle={USENIX Security Symposium},
  year={2017}
}
@article{stefanov2018pathoram,
  title={Path ORAM: An Extremely Simple Oblivious RAM Protocol},
  author={Stefanov, Emil and Van Dijk, Marten and Shi, Elaine and Chan, T-H Hubert and Fletcher, Christopher and Ren, Ling and Yu, Xiangyao and Devadas, Srinivas},
  journal={Journal of the ACM},
  year={2018}
}
`;

const SAMPLE_REBUTTALS = Object.freeze({
  'ml-iclr': [
    '### General Response & New Multi-Seed Ablation Results',
    'We thank the reviewers for their sharp methodological feedback. During the discussion window we ran 5-seed replications and full component ablations on LongBench and Scrolls under the identical 64 A100 GPU-hour compute budget.',
    '',
    '### Response to empirical-skeptic (F1 @ [SEC:4] - Component Ablation)',
    'We added a controlled component ablation in Table R1 (Section 4.3, 5 random seeds): removing spectral projection drops LongBench from 50.2 +/- 0.3 to 47.4 +/- 0.4 (-2.8 points, p = 0.004); removing entropy regularization drops LongBench to 48.1 +/- 0.5 due to sink-block collapse; removing the 512-token local sliding window drops Scrolls from 41.1 +/- 0.2 to 37.9 +/- 0.4. We narrow our claims strictly to 7B English long-context benchmarks up to 32K tokens and explicitly acknowledge the 6.3% gap on single-token pointer chasing.',
    '',
    '### Response to methods-rigor (F1 @ [SEC:4] - Multi-Seed Variance & Significance)',
    'We completed 5-seed runs for every row in Table 1 (Section 4): SpectralGate achieves 50.2 +/- 0.31 on LongBench vs FlashAttention-2 46.8 +/- 0.28 (paired t-test t(4) = 14.2, p = 0.0001) and 41.1 +/- 0.24 on Scrolls vs 38.4 +/- 0.29 (p = 0.0003). All variance tables and seed scripts are integrated into the revised PDF and anonymous artifact.',
  ].join('\n'),
  'sys-osdi': [
    '### Response to systems-artifact (F1 @ [SEC:4] - Real-Workload Evaluation)',
    'We integrated FlashRing as the storage backend for RocksDB 8.9 and evaluated real YCSB-A/B/C workloads and a 24-hour Meta production block trace on physical PCIe Gen5 NVMe SSDs (Section 4.2, Table R2). On YCSB-A (50% updates, Zipfian skew 0.99), FlashRing achieves 1.84x higher throughput than ext4+io_uring while cutting p99 write tail latency from 4.8 ms to 1.9 ms with 6.4% host CPU overhead.',
    '',
    '### Response to empirical-skeptic (F1, F2, F3 @ [SEC:1], [SEC:4] - Baselines, Ablations & Scope)',
    'We removed all universal overclaims ("eliminates all I/O stalls", "always outperforms") from the Abstract and Section 1, bounding our claims strictly to multi-core NVMe workloads with >= 8 threads. Table R1 adds tuned SPDK Blobstore, F2FS, and XFS+io_uring baselines under identical hardware, plus an ablation isolating per-core ring queues (+41% IOPS), shard hashing (+28% IOPS), and epoch slab reclamation (-53% p99 latency). We acknowledge a 14% memory overhead for shadow epoch buffers.',
  ].join('\n'),
  'sec-sp': [
    '### Response to ethics-impact (F1, F2, F3 @ [TIER0], [SEC:2], [SEC:4] - Blinding, Threat Model & Ethics)',
    '1. Double-blind compliance: We scrubbed the non-anonymous GitHub repository URL immediately from the Abstract and Section 3, migrating all artifacts to an anonymized Zenodo bundle with zero author metadata.',
    '2. Formal Threat Model (new Section 2.1): We added an explicit formal Threat Model defining a co-resident privileged OS/hypervisor adversary capable of fine-grained LLC Prime+Probe, Flush+Reload, and cross-core timing observation, while explicitly placing physical power/EM channels and unmitigated SMT port contention out of scope. We also added an adaptive synchronization attacker evaluation (Table R1, Section 3.3): an epoch-tracking adaptive spy achieves 53.1 +/- 0.8% bit recovery (0.041 bits/trace across 50,000 traces) when epoch length is jittered randomly in [140, 260] microseconds.',
    '3. Ethics & Responsible Disclosure (new Section 5): All experiments ran strictly on local lab hardware with no third-party production systems affected; we coordinated disclosure notes with the Intel PSIRT security team and verified zero live harm.',
    '',
    '### Response to systems-artifact & methods-rigor (F1 @ [SEC:3] - Real Deployment & Statistical Rigor)',
    'We added an end-to-end Nginx + OpenSSL 3.0 TLS 1.3 handshake deployment benchmark (Table R2, Section 3.4, 5 independent runs): EnclaveShield sustains 14,820 handshakes/sec vs 15,610 unprotected (5.1 +/- 0.4% throughput overhead, p99 handshake latency +0.42 ms, p < 0.001 on 5-seed paired runs). We narrow our security claims strictly to LLC timing channels on non-SMT cores.',
  ].join('\n'),
});

export const DEMO_CASES = Object.freeze({
  'ml-iclr': Object.freeze({
    id: 'ml-iclr',
    shortLabel: 'ICLR · ML',
    title: 'Spectral-Gated Sparse Routing for Long-Context Representation Learning',
    venueId: 'iclr',
    subfield: 'ai-ml',
    tier: 'standard',
    forcePastTier0: false,
    filename: 'spectralgate-iclr.tex',
    highlight: 'AI-cliche abstract + missing ablation/variance + Kill Cam fluff strike + evidence-backed R2 Position Flip',
    badges: Object.freeze(['Kill Cam Strike', 'R2 Position Flip', 'De-AI Fatigue', 'ICLR {1,3,5,6,8,10}']),
    manuscriptText: ML_ICLR_TEX,
    bibContent: ML_ICLR_BIB,
    sampleRebuttalDraft: SAMPLE_REBUTTALS['ml-iclr'],
  }),
  'sys-osdi': Object.freeze({
    id: 'sys-osdi',
    shortLabel: 'OSDI · Systems',
    title: 'FlashRing: Lock-Free NVMe Block Scheduling for High-Throughput Kernel Storage',
    venueId: 'osdi',
    subfield: 'systems-net-arch',
    tier: 'standard',
    forcePastTier0: false,
    filename: 'flashring-osdi.tex',
    highlight: 'Kernel/NVMe framing vs synthetic microbenchmark gap -> High-Confidence Reject Veto + OSDI Champion coaching',
    badges: Object.freeze(['High-Conf Reject Veto', 'Spread >= 4 Arbitration', 'OSDI Champion Story', 'HotCRP 1-5']),
    manuscriptText: SYS_OSDI_TEX,
    bibContent: SYS_OSDI_BIB,
    sampleRebuttalDraft: SAMPLE_REBUTTALS['sys-osdi'],
  }),
  'sec-sp': Object.freeze({
    id: 'sec-sp',
    shortLabel: 'IEEE S&P · Security',
    title: 'EnclaveShield: Randomized Cache Partitioning Against Microarchitectural Timing Side-Channels',
    venueId: 'ieee-sp',
    subfield: 'security-privacy',
    tier: 'standard',
    forcePastTier0: true,
    filename: 'enclaveshield-sp.tex',
    highlight: 'Double-blind GitHub leak BLOCKER + missing Threat Model & Ethics critique + live Rebuttal Flip simulation',
    badges: Object.freeze(['Tier-0 Blinding Leak', 'Threat-Model Critique', 'Live Rebuttal Sim', 'Oakland Major Rev']),
    manuscriptText: SEC_SP_TEX,
    bibContent: SEC_SP_BIB,
    sampleRebuttalDraft: SAMPLE_REBUTTALS['sec-sp'],
  }),
});

const DEMO_ALIASES = Object.freeze({
  'ml-iclr': 'ml-iclr',
  iclr: 'ml-iclr',
  ml: 'ml-iclr',
  'sys-osdi': 'sys-osdi',
  osdi: 'sys-osdi',
  sys: 'sys-osdi',
  systems: 'sys-osdi',
  'sec-sp': 'sec-sp',
  sp: 'sec-sp',
  'ieee-sp': 'sec-sp',
  oakland: 'sec-sp',
  sec: 'sec-sp',
  security: 'sec-sp',
});

export function listDemoCases() {
  return Object.values(DEMO_CASES).map((c) => ({
    id: c.id,
    shortLabel: c.shortLabel,
    title: c.title,
    venueId: c.venueId,
    subfield: c.subfield,
    highlight: c.highlight,
    badges: [...c.badges],
  }));
}

export function getDemoCase(caseId) {
  const key = DEMO_ALIASES[String(caseId || '').trim().toLowerCase()];
  return key ? DEMO_CASES[key] : null;
}

/**
 * Runs a complete offline demo case live through the real AreaChair pipeline:
 * ingestManuscript -> matchVenues -> runTier0Preflight -> scanDeAi -> buildRewritePlan
 * -> analyzeStorytelling -> runApiRoundtable (mock/deterministic) -> buildRevisionPlan
 * -> simulateRebuttal. Zero API keys, zero disk writes, zero hardcoded output blobs.
 */
export async function runDemoCase(caseId = 'ml-iclr', opts = {}) {
  const demo = getDemoCase(caseId);
  if (!demo) {
    const err = new Error(`Unknown demo case "${caseId}". Valid cases: ${Object.keys(DEMO_CASES).join(', ')}.`);
    err.code = 'DEMO_CASE_NOT_FOUND';
    throw err;
  }

  const onProgress = typeof opts.onProgress === 'function' ? opts.onProgress : null;
  const emit = (type, payload) => {
    if (onProgress) {
      try {
        onProgress(type, payload);
      } catch {
        // Ignore observer callback errors
      }
    }
  };

  emit('demo_started', { caseId: demo.id, venueId: demo.venueId, title: demo.title });

  const venueSpec = getVenue(demo.venueId, opts.rootDir);
  if (!venueSpec) {
    throw new Error(`Venue "${demo.venueId}" missing from registry.`);
  }

  const manuscript = ingestManuscript({
    filename: demo.filename,
    text: demo.manuscriptText,
    extraFiles: { 'refs.bib': demo.bibContent },
  });

  const venueMatches = matchVenues(manuscript, { top: 8, rootDir: opts.rootDir });
  emit('ingest_complete', {
    caseId: demo.id,
    title: manuscript.title,
    bodyWords: manuscript.metrics.bodyWords,
    topVenue: venueMatches.matches[0]?.venueId || demo.venueId,
  });

  const tier0 = await runTier0Preflight(manuscript, venueSpec);
  emit('tier0_complete', {
    caseId: demo.id,
    verdict: tier0.verdict,
    blockers: tier0.summary.blockers,
    warnings: tier0.summary.warnings,
  });

  const deai = scanDeAi(manuscript, { subfield: venueSpec.subfield, venueSpec });
  const deaiRewritePlan = buildRewritePlan(deai, venueSpec);
  emit('deai_complete', {
    caseId: demo.id,
    overallFlavorIndex: deai.overallFlavorIndex,
    riskBand: deai.riskBand,
    findingsCount: deai.findings.length,
  });

  const storyAudit = analyzeStorytelling(manuscript, venueSpec);

  const report = await runApiRoundtable({
    manuscript,
    venueSpec,
    tier0Report: tier0,
    deaiReport: deai,
    tier: opts.tier || demo.tier || 'standard',
    roundtableMode: 'api',
    model: 'mock/deterministic',
    forcePastTier0: opts.forcePastTier0 ?? Boolean(demo.forcePastTier0),
    revisionPlanBuilder: (ctx) => buildRevisionPlan({ ...ctx, storyAudit }),
  });

  const events = report.roundtableTrace?.events || [];
  for (const ev of events) {
    if (ev.type === 'r1_sealed' || ev.type === 'gate_blocked' || ev.type === 'position_flipped' || ev.type === 'ac_gate_computed') {
      emit('roundtable_event', {
        caseId: demo.id,
        seq: ev.seq,
        type: ev.type,
        phase: ev.phase,
        seatId: ev.seatId || null,
        killCam: ev.killCam || null,
        positionFlip: ev.positionFlip || null,
      });
    }
  }

  const rebuttalSimulation = demo.sampleRebuttalDraft
    ? simulateRebuttal({
      manuscript,
      reviewReport: report,
      rebuttalDraft: demo.sampleRebuttalDraft,
      venueSpec,
      model: 'mock/deterministic',
    })
    : null;

  const fullResult = {
    ...report,
    demoCaseId: demo.id,
    demoMeta: {
      id: demo.id,
      shortLabel: demo.shortLabel,
      highlight: demo.highlight,
      badges: [...demo.badges],
      forcedPastTier0ForShowcase: Boolean(demo.forcePastTier0 && tier0.earlyExitHold),
    },
    manuscript: {
      sourceFormat: manuscript.sourceFormat,
      rootFile: manuscript.rootFile,
      title: manuscript.title,
      abstract: manuscript.abstract,
      sections: manuscript.sections,
      captions: manuscript.captions,
      metrics: manuscript.metrics,
      warnings: manuscript.warnings,
      contentSha256: manuscript.contentSha256,
      sectionExcerpts: buildSectionExcerpts(manuscript),
    },
    venueSpec,
    venueMatches,
    storyAudit,
    deaiRewritePlan,
    sampleRebuttalDraft: demo.sampleRebuttalDraft,
    rebuttalSimulation,
  };

  emit('review_complete', {
    caseId: demo.id,
    runId: report.runId,
    verdict: report.mathGate?.verdict || report.status,
    venueNativeDecision: report.mathGate?.venueNativeDecision || report.status,
    killCamStrikes: report.roundtableTrace?.killCamStrikes || 0,
    positionFlips: (report.roundtableTrace?.positionFlips || []).length,
  });

  return fullResult;
}

export function buildSectionExcerpts(manuscript) {
  const text = String(manuscript?.manuscriptText || '');
  const excerpts = {};
  if (manuscript?.abstract) {
    excerpts['[SEC:0]'] = {
      anchor: '[SEC:0]',
      title: 'Abstract',
      excerpt: String(manuscript.abstract).slice(0, 900),
    };
  }
  for (const sec of manuscript?.sections || []) {
    const start = Number.isInteger(sec.startOffset) ? sec.startOffset : 0;
    const end = Number.isInteger(sec.endOffset) && sec.endOffset > start
      ? Math.min(sec.endOffset, start + 1100)
      : Math.min(text.length, start + 1100);
    excerpts[sec.anchor] = {
      anchor: sec.anchor,
      title: sec.title || sec.anchor,
      excerpt: text.slice(start, end).trim(),
    };
  }
  for (const cap of manuscript?.captions || []) {
    excerpts[cap.anchor] = {
      anchor: cap.anchor,
      title: cap.kind === 'table' ? `Table ${cap.index}` : `Figure ${cap.index}`,
      excerpt: String(cap.text || '').slice(0, 600),
    };
  }
  return excerpts;
}
