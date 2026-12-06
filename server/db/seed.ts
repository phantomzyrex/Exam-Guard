import bcrypt from 'bcryptjs';
import crypto from 'crypto';
import type {
  Accommodation,
  Answer,
  Attempt,
  AuditLog,
  Batch,
  BatchMember,
  Exam,
  ExamAssignment,
  ProctorAction,
  ProctorEvent,
  Question,
  ReEvaluation,
  Snapshot,
  SystemSettings,
  User,
} from '../../src/shared/types.ts';
import { PROCTOR_PRESETS } from '../../src/shared/constants.ts';
import { generateFrozenPaper } from '../../src/shared/shuffle.ts';
import { gradeQuestionResponse } from '../../src/shared/grading.ts';
import { calculateRiskScore } from '../../src/shared/risk.ts';

export interface DatabaseState {
  users: User[];
  batches: Batch[];
  batchMembers: BatchMember[];
  questions: Question[];
  exams: Exam[];
  examAssignments: ExamAssignment[];
  accommodations: Accommodation[];
  attempts: Attempt[];
  answers: Answer[];
  proctorEvents: ProctorEvent[];
  snapshots: Snapshot[];
  proctorActions: ProctorAction[];
  reEvaluations: ReEvaluation[];
  auditLogs: AuditLog[];
  settings: SystemSettings;
  refreshTokens: Record<string, { userId: string; expiresAt: string }>;
  passwordResetTokens: Record<string, { userId: string; expiresAt: string }>;
}

const SNAPSHOT_FOCUSED = '/src/assets/images/snapshot_student_focused_1796552200054.jpg';
const SNAPSHOT_AWAY = '/src/assets/images/snapshot_student_away_1796552201249.jpg';
const SNAPSHOT_MULTI = '/src/assets/images/snapshot_multiple_faces_1796552204608.jpg';

export function buildSeedDatabase(): DatabaseState {
  const now = Date.now();
  const iso = (offsetMs: number) => new Date(now + offsetMs).toISOString();

  const adminHash = bcrypt.hashSync('Admin@1234', 10);
  const teacherHash = bcrypt.hashSync('Teacher@1234', 10);
  const proctorHash = bcrypt.hashSync('Proctor@1234', 10);
  const studentHash = bcrypt.hashSync('Student@1234', 10);

  const users: User[] = [
    {
      id: 'usr-admin-1',
      name: 'Dr. Elena Vance',
      email: 'admin@examguard.edu',
      passwordHash: adminHash,
      role: 'ADMIN',
      mustChangePassword: false,
      isActive: true,
      failedLoginAttempts: 0,
      lockedUntil: null,
      createdAt: iso(-90 * 86400_000),
    },
    {
      id: 'usr-teacher-1',
      name: 'Prof. Marcus Chen',
      email: 'teacher@examguard.edu',
      passwordHash: teacherHash,
      role: 'TEACHER',
      mustChangePassword: false,
      isActive: true,
      failedLoginAttempts: 0,
      lockedUntil: null,
      createdAt: iso(-85 * 86400_000),
    },
    {
      id: 'usr-proctor-1',
      name: 'Nadia Kowalski',
      email: 'proctor@examguard.edu',
      passwordHash: proctorHash,
      role: 'PROCTOR',
      mustChangePassword: false,
      isActive: true,
      failedLoginAttempts: 0,
      lockedUntil: null,
      createdAt: iso(-80 * 86400_000),
    },
  ];

  const studentNames = [
    'Aarav Sharma',
    'Priya Nair',
    'Liam O’Connor',
    'Sofia Morales',
    'Noah Takahashi',
    'Maya Lin',
    'Daniel Okafor',
    'Hannah Bergstrom',
    'Lucas Pereira',
    'Zara Al-Mansoor',
  ];

  studentNames.forEach((name, idx) => {
    users.push({
      id: `usr-student-${idx + 1}`,
      name,
      email: `student${idx + 1}@examguard.edu`,
      passwordHash: studentHash,
      role: 'STUDENT',
      mustChangePassword: false,
      isActive: true,
      failedLoginAttempts: 0,
      lockedUntil: null,
      createdAt: iso(-(60 - idx) * 86400_000),
    });
  });

  const batches: Batch[] = [
    {
      id: 'batch-cse-a',
      name: 'CSE-A 2026',
      description: 'B.S. Computer Science — Section A (Core Systems & Algorithms)',
      createdAt: iso(-75 * 86400_000),
    },
    {
      id: 'batch-cse-b',
      name: 'CSE-B 2026',
      description: 'B.S. Computer Science — Section B (Core Systems & Algorithms)',
      createdAt: iso(-74 * 86400_000),
    },
  ];

  const batchMembers: BatchMember[] = [];
  for (let i = 1; i <= 10; i++) {
    batchMembers.push({
      id: `bm-${i}`,
      batchId: i <= 5 ? 'batch-cse-a' : 'batch-cse-b',
      userId: `usr-student-${i}`,
      joinedAt: iso(-70 * 86400_000),
    });
  }

  // 40 realistic university-level questions across all 6 question types
  const rawQuestions: Array<Omit<Question, 'id' | 'authorId' | 'imageKey' | 'isArchived' | 'createdAt'>> = [
    // 1-14: SINGLE_MCQ
    {
      type: 'SINGLE_MCQ',
      text: 'What is the worst-case time complexity of searching for an element in a balanced AVL tree with $n$ nodes?',
      options: [
        { id: 'a', text: 'O(1)' },
        { id: 'b', text: 'O(log n)' },
        { id: 'c', text: 'O(n)' },
        { id: 'd', text: 'O(n log n)' },
      ],
      correctAnswer: { optionId: 'b' },
      marks: 4,
      negativeMarks: 1,
      difficulty: 'EASY',
      subject: 'Data Structures',
      tags: ['trees', 'complexity', 'avl'],
      explanation: 'AVL trees maintain a height bound of O(log n), guaranteeing logarithmic search time.',
    },
    {
      type: 'SINGLE_MCQ',
      text: 'Which graph traversal algorithm naturally finds the shortest path in an unweighted directed graph?',
      options: [
        { id: 'a', text: 'Depth-First Search (DFS)' },
        { id: 'b', text: 'Breadth-First Search (BFS)' },
        { id: 'c', text: 'Topological Sort' },
        { id: 'd', text: 'Kruskal’s Algorithm' },
      ],
      correctAnswer: { optionId: 'b' },
      marks: 4,
      negativeMarks: 1,
      difficulty: 'EASY',
      subject: 'Algorithms',
      tags: ['graphs', 'bfs'],
      explanation: 'BFS explores vertices level by level, so the first time a target is reached corresponds to the minimum edge count.',
    },
    {
      type: 'SINGLE_MCQ',
      text: 'Which data structure provides amortized O(1) insertion at the back and O(1) random access by index?',
      options: [
        { id: 'a', text: 'Singly Linked List' },
        { id: 'b', text: 'Dynamic Array (Vector)' },
        { id: 'c', text: 'Red-Black Tree' },
        { id: 'd', text: 'Binary Heap' },
      ],
      correctAnswer: { optionId: 'b' },
      marks: 4,
      negativeMarks: 1,
      difficulty: 'EASY',
      subject: 'Data Structures',
      tags: ['arrays', 'amortized'],
      explanation: 'Geometric resizing gives amortized O(1) push-back while contiguous memory provides O(1) indexing.',
    },
    {
      type: 'SINGLE_MCQ',
      text: 'In Dijkstra’s algorithm implemented with a binary min-heap on a graph with $V$ vertices and $E$ edges, what is the asymptotic time complexity?',
      options: [
        { id: 'a', text: 'O(V^2)' },
        { id: 'b', text: 'O((V + E) log V)' },
        { id: 'c', text: 'O(V E)' },
        { id: 'd', text: 'O(E log E + V^2)' },
      ],
      correctAnswer: { optionId: 'b' },
      marks: 4,
      negativeMarks: 1,
      difficulty: 'MEDIUM',
      subject: 'Algorithms',
      tags: ['graphs', 'shortest-path', 'heaps'],
      explanation: 'Each extract-min and decrease-key takes O(log V), leading to O((V + E) log V).',
    },
    {
      type: 'SINGLE_MCQ',
      text: 'Which sorting algorithm is NOT comparison-based and can run in linear time O(n + k) for bounded integer keys?',
      options: [
        { id: 'a', text: 'Merge Sort' },
        { id: 'b', text: 'Heapsort' },
        { id: 'c', text: 'Counting Sort' },
        { id: 'd', text: 'Quicksort' },
      ],
      correctAnswer: { optionId: 'c' },
      marks: 4,
      negativeMarks: 1,
      difficulty: 'EASY',
      subject: 'Algorithms',
      tags: ['sorting', 'complexity'],
      explanation: 'Counting Sort uses key frequencies rather than pairwise comparisons, bypassing the Ω(n log n) lower bound.',
    },
    {
      type: 'SINGLE_MCQ',
      text: 'What is the recurrence relation describing standard Merge Sort on an array of size $n$?',
      options: [
        { id: 'a', text: 'T(n) = T(n - 1) + O(n)' },
        { id: 'b', text: 'T(n) = 2T(n / 2) + O(n)' },
        { id: 'c', text: 'T(n) = 2T(n / 2) + O(1)' },
        { id: 'd', text: 'T(n) = T(n / 2) + O(log n)' },
      ],
      correctAnswer: { optionId: 'b' },
      marks: 4,
      negativeMarks: 1,
      difficulty: 'MEDIUM',
      subject: 'Algorithms',
      tags: ['sorting', 'divide-and-conquer'],
      explanation: 'Merge Sort divides into two subproblems of size n/2 and merges them in O(n) time.',
    },
    {
      type: 'SINGLE_MCQ',
      text: 'Which page replacement algorithm suffers from Belady’s anomaly?',
      options: [
        { id: 'a', text: 'Least Recently Used (LRU)' },
        { id: 'b', text: 'Optimal (Belady’s MIN)' },
        { id: 'c', text: 'First-In First-Out (FIFO)' },
        { id: 'd', text: 'Least Frequently Used (LFU)' },
      ],
      correctAnswer: { optionId: 'c' },
      marks: 4,
      negativeMarks: 1,
      difficulty: 'MEDIUM',
      subject: 'Operating Systems',
      tags: ['virtual-memory', 'paging'],
      explanation: 'FIFO is not a stack algorithm, so allocating more page frames can counter-intuitively increase page faults.',
    },
    {
      type: 'SINGLE_MCQ',
      text: 'In Unix-like operating systems, what does the `fork()` system call return to the newly created child process?',
      options: [
        { id: 'a', text: 'The parent’s PID' },
        { id: 'b', text: 'The child’s own PID' },
        { id: 'c', text: '0' },
        { id: 'd', text: '-1' },
      ],
      correctAnswer: { optionId: 'c' },
      marks: 4,
      negativeMarks: 1,
      difficulty: 'EASY',
      subject: 'Operating Systems',
      tags: ['processes', 'syscalls'],
      explanation: 'fork() returns 0 in the child process, the child PID (>0) in the parent, and -1 on error.',
    },
    {
      type: 'SINGLE_MCQ',
      text: 'Which CPU scheduling policy minimizes average waiting time for a known batch of non-preemptive jobs arriving together?',
      options: [
        { id: 'a', text: 'Round Robin' },
        { id: 'b', text: 'Shortest Job First (SJF)' },
        { id: 'c', text: 'First-Come First-Served (FCFS)' },
        { id: 'd', text: 'Priority Aging' },
      ],
      correctAnswer: { optionId: 'b' },
      marks: 4,
      negativeMarks: 1,
      difficulty: 'EASY',
      subject: 'Operating Systems',
      tags: ['scheduling', 'cpu'],
      explanation: 'By an exchange argument, executing shorter burst jobs first provably minimizes mean waiting time.',
    },
    {
      type: 'SINGLE_MCQ',
      text: 'In a relational database, which isolation level prevents phantom reads under the ANSI SQL standard?',
      options: [
        { id: 'a', text: 'Read Uncommitted' },
        { id: 'b', text: 'Read Committed' },
        { id: 'c', text: 'Repeatable Read' },
        { id: 'd', text: 'Serializable' },
      ],
      correctAnswer: { optionId: 'd' },
      marks: 4,
      negativeMarks: 1,
      difficulty: 'MEDIUM',
      subject: 'Database Systems',
      tags: ['transactions', 'isolation'],
      explanation: 'ANSI SQL defines Serializable as the isolation level guaranteeing freedom from dirty, non-repeatable, and phantom reads.',
    },
    {
      type: 'SINGLE_MCQ',
      text: 'Which B+ Tree property makes it superior to a standard binary search tree for disk-backed database indexes?',
      options: [
        { id: 'a', text: 'Every node stores exactly two keys' },
        { id: 'b', text: 'High branching factor minimizes disk I/O height and leaf nodes are linked for range scans' },
        { id: 'c', text: 'Keys are hashed before insertion' },
        { id: 'd', text: 'It requires no rebalancing on deletion' },
      ],
      correctAnswer: { optionId: 'b' },
      marks: 4,
      negativeMarks: 1,
      difficulty: 'MEDIUM',
      subject: 'Database Systems',
      tags: ['indexing', 'trees'],
      explanation: 'High fan-out aligns nodes with disk pages (3–4 levels for millions of rows) and linked leaves accelerate range queries.',
    },
    {
      type: 'SINGLE_MCQ',
      text: 'In TCP congestion control, what happens to the congestion window (`cwnd`) immediately after detecting a 3-duplicate-ACK fast retransmit event in TCP Reno?',
      options: [
        { id: 'a', text: 'It resets to 1 MSS' },
        { id: 'b', text: 'It halves (multiplicative decrease)' },
        { id: 'c', text: 'It doubles exponentially' },
        { id: 'd', text: 'It remains unchanged' },
      ],
      correctAnswer: { optionId: 'b' },
      marks: 4,
      negativeMarks: 1,
      difficulty: 'HARD',
      subject: 'Computer Networks',
      tags: ['tcp', 'congestion'],
      explanation: 'TCP Reno enters Fast Recovery on 3 duplicate ACKs by cutting ssthresh and cwnd in half rather than dropping to 1 MSS.',
    },
    {
      type: 'SINGLE_MCQ',
      text: 'What is the amortized cost of `union` and `find` operations in a Disjoint Set Union (Union-Find) with both path compression and union by rank?',
      options: [
        { id: 'a', text: 'O(log n)' },
        { id: 'b', text: 'O(α(n)) where α is the inverse Ackermann function' },
        { id: 'c', text: 'O(sqrt(n))' },
        { id: 'd', text: 'O(log log n)' },
      ],
      correctAnswer: { optionId: 'b' },
      marks: 4,
      negativeMarks: 1,
      difficulty: 'HARD',
      subject: 'Data Structures',
      tags: ['graphs', 'union-find', 'amortized'],
      explanation: 'Tarjan proved that path compression combined with union by rank/size achieves O(α(n)) amortized time per operation.',
    },
    {
      type: 'SINGLE_MCQ',
      text: 'Which condition is NOT one of the four Coffman conditions necessary for deadlock?',
      options: [
        { id: 'a', text: 'Mutual Exclusion' },
        { id: 'b', text: 'Hold and Wait' },
        { id: 'c', text: 'Preemptive Scheduling' },
        { id: 'd', text: 'Circular Wait' },
      ],
      correctAnswer: { optionId: 'c' },
      marks: 4,
      negativeMarks: 1,
      difficulty: 'EASY',
      subject: 'Operating Systems',
      tags: ['deadlock', 'concurrency'],
      explanation: 'Deadlock requires NO preemption (alongside Mutual Exclusion, Hold and Wait, and Circular Wait).',
    },

    // 15-21: MULTI_MCQ (partial credit)
    {
      type: 'MULTI_MCQ',
      text: 'Select ALL sorting algorithms that are **stable** in their standard textbook implementations.',
      options: [
        { id: 'a', text: 'Merge Sort' },
        { id: 'b', text: 'Insertion Sort' },
        { id: 'c', text: 'Heapsort' },
        { id: 'd', text: 'In-place Quicksort (Lomuto partition)' },
      ],
      correctAnswer: { optionIds: ['a', 'b'] },
      marks: 4,
      negativeMarks: 1,
      difficulty: 'MEDIUM',
      subject: 'Algorithms',
      tags: ['sorting', 'stability'],
      explanation: 'Merge Sort and Insertion Sort preserve relative order of equal keys; standard Heapsort and in-place Quicksort do not.',
    },
    {
      type: 'MULTI_MCQ',
      text: 'Which of the following statements are true about **Red-Black Trees**? (Select all that apply)',
      options: [
        { id: 'a', text: 'Every path from a node to its descendant NULL leaves contains the same number of black nodes' },
        { id: 'b', text: 'No red node can have a red child' },
        { id: 'c', text: 'The tree is always strictly height-balanced within ±1 like AVL trees' },
        { id: 'd', text: 'Insertion and deletion take O(log n) worst-case time' },
      ],
      correctAnswer: { optionIds: ['a', 'b', 'd'] },
      marks: 6,
      negativeMarks: 1,
      difficulty: 'MEDIUM',
      subject: 'Data Structures',
      tags: ['trees', 'red-black'],
      explanation: 'Red-Black trees enforce black-height and no consecutive red nodes, ensuring O(log n) height (up to 2 log2(n+1)), not ±1 AVL balance.',
    },
    {
      type: 'MULTI_MCQ',
      text: 'Which concurrency primitives can directly prevent a race condition in a critical section shared by multiple threads?',
      options: [
        { id: 'a', text: 'Mutex lock' },
        { id: 'b', text: 'Binary semaphore initialized to 1' },
        { id: 'c', text: 'Atomic Compare-And-Swap (CAS) spinlock' },
        { id: 'd', text: 'Unsynchronized volatile read without locking' },
      ],
      correctAnswer: { optionIds: ['a', 'b', 'c'] },
      marks: 6,
      negativeMarks: 1,
      difficulty: 'MEDIUM',
      subject: 'Operating Systems',
      tags: ['concurrency', 'synchronization'],
      explanation: 'Mutexes, binary semaphores, and CAS-based locks enforce mutual exclusion; bare reads do not synchronize compound critical sections.',
    },
    {
      type: 'MULTI_MCQ',
      text: 'Which properties hold for a Minimum Spanning Tree (MST) of a connected undirected graph with distinct positive edge weights?',
      options: [
        { id: 'a', text: 'The MST is unique' },
        { id: 'b', text: 'It contains exactly V - 1 edges' },
        { id: 'c', text: 'The lightest edge crossing any cut belongs to the MST' },
        { id: 'd', text: 'It always gives shortest paths from every vertex to every other vertex' },
      ],
      correctAnswer: { optionIds: ['a', 'b', 'c'] },
      marks: 6,
      negativeMarks: 1,
      difficulty: 'HARD',
      subject: 'Algorithms',
      tags: ['graphs', 'mst'],
      explanation: 'Distinct weights guarantee a unique MST of V-1 edges satisfying the cut property; MST paths are not necessarily shortest paths.',
    },
    {
      type: 'MULTI_MCQ',
      text: 'Which of the following are valid ACID properties in relational database transactions?',
      options: [
        { id: 'a', text: 'Atomicity' },
        { id: 'b', text: 'Availability' },
        { id: 'c', text: 'Isolation' },
        { id: 'd', text: 'Durability' },
      ],
      correctAnswer: { optionIds: ['a', 'c', 'd'] },
      marks: 4,
      negativeMarks: 0.5,
      difficulty: 'EASY',
      subject: 'Database Systems',
      tags: ['transactions', 'acid'],
      explanation: 'ACID stands for Atomicity, Consistency, Isolation, Durability. Availability is part of CAP.',
    },
    {
      type: 'MULTI_MCQ',
      text: 'In virtual memory systems, which mechanisms help reduce the cost of address translation?',
      options: [
        { id: 'a', text: 'Translation Lookaside Buffer (TLB)' },
        { id: 'b', text: 'Huge / Super pages (e.g., 2 MB)' },
        { id: 'c', text: 'Swapping every process to disk on context switch' },
        { id: 'd', text: 'Address Space Identifiers (ASIDs) in TLB entries' },
      ],
      correctAnswer: { optionIds: ['a', 'b', 'd'] },
      marks: 6,
      negativeMarks: 1,
      difficulty: 'HARD',
      subject: 'Operating Systems',
      tags: ['virtual-memory', 'tlb'],
      explanation: 'TLBs, huge pages, and ASIDs reduce translation overhead and TLB flushes.',
    },
    {
      type: 'MULTI_MCQ',
      text: 'Select ALL valid applications of Hash Tables with O(1) expected lookup:',
      options: [
        { id: 'a', text: 'Symbol tables in compilers' },
        { id: 'b', text: 'Memoization caches in dynamic programming' },
        { id: 'c', text: 'Range queries returning sorted elements between k1 and k2 in O(log n + m)' },
        { id: 'd', text: 'Deduplicating streaming keys' },
      ],
      correctAnswer: { optionIds: ['a', 'b', 'd'] },
      marks: 4,
      negativeMarks: 0.5,
      difficulty: 'EASY',
      subject: 'Data Structures',
      tags: ['hashing', 'complexity'],
      explanation: 'Hash tables do not maintain key ordering, so ordered range queries require balanced BSTs or B-trees.',
    },

    // 22-27: TRUE_FALSE
    {
      type: 'TRUE_FALSE',
      text: 'True or False: Dijkstra’s shortest-path algorithm always produces correct shortest paths on graphs containing negative edge weights as long as there are no negative cycles.',
      options: [],
      correctAnswer: { booleanValue: false },
      marks: 2,
      negativeMarks: 0.5,
      difficulty: 'EASY',
      subject: 'Algorithms',
      tags: ['graphs', 'shortest-path'],
      explanation: 'False. Dijkstra greedily finalizes vertices assuming non-negative weights; Bellman-Ford handles negative edge weights.',
    },
    {
      type: 'TRUE_FALSE',
      text: 'True or False: Building a binary heap from an arbitrary array of $n$ elements using bottom-up Floyd heapify runs in O(n) worst-case time.',
      options: [],
      correctAnswer: { booleanValue: true },
      marks: 2,
      negativeMarks: 0.5,
      difficulty: 'MEDIUM',
      subject: 'Data Structures',
      tags: ['heaps', 'complexity'],
      explanation: 'True. Most nodes are near the leaves with small sift-down height, summing to O(n).',
    },
    {
      type: 'TRUE_FALSE',
      text: 'True or False: Threads within the same OS process share the same virtual address space (heap and global variables) while maintaining separate call stacks and registers.',
      options: [],
      correctAnswer: { booleanValue: true },
      marks: 2,
      negativeMarks: 0.5,
      difficulty: 'EASY',
      subject: 'Operating Systems',
      tags: ['threads', 'processes'],
      explanation: 'True. Shared address space enables fast inter-thread communication while per-thread stacks preserve independent execution.',
    },
    {
      type: 'TRUE_FALSE',
      text: 'True or False: Every Binary Search Tree (BST) with $n$ nodes has height O(log n).',
      options: [],
      correctAnswer: { booleanValue: false },
      marks: 2,
      negativeMarks: 0.5,
      difficulty: 'EASY',
      subject: 'Data Structures',
      tags: ['trees', 'bst'],
      explanation: 'False. Inserting sorted keys into an unbalanced BST degrades it into a linked list of height O(n).',
    },
    {
      type: 'TRUE_FALSE',
      text: 'True or False: Copy-on-Write (CoW) allows `fork()` to defer duplicating physical memory pages until either parent or child writes to a shared page.',
      options: [],
      correctAnswer: { booleanValue: true },
      marks: 2,
      negativeMarks: 0.5,
      difficulty: 'MEDIUM',
      subject: 'Operating Systems',
      tags: ['virtual-memory', 'processes'],
      explanation: 'True. CoW marks shared pages read-only and traps writes to allocate private copies lazily.',
    },
    {
      type: 'TRUE_FALSE',
      text: 'True or False: A Directed Acyclic Graph (DAG) always has at least one valid topological ordering.',
      options: [],
      correctAnswer: { booleanValue: true },
      marks: 2,
      negativeMarks: 0.5,
      difficulty: 'EASY',
      subject: 'Algorithms',
      tags: ['graphs', 'dag'],
      explanation: 'True. Acyclicity guarantees at least one source vertex with in-degree 0 at every step of Kahn’s algorithm.',
    },

    // 28-33: NUMERIC (with tolerance)
    {
      type: 'NUMERIC',
      text: 'What is the maximum number of nodes in a complete binary tree of height $h = 5$ (where a single root node has height $0$)?',
      options: [],
      correctAnswer: { numericValue: 63, tolerance: 0 },
      marks: 4,
      negativeMarks: 0,
      difficulty: 'EASY',
      subject: 'Data Structures',
      tags: ['trees', 'binary-tree'],
      explanation: 'A full binary tree of height h has 2^(h+1) - 1 nodes. For h = 5: 2^6 - 1 = 63.',
    },
    {
      type: 'NUMERIC',
      text: 'A 32-bit virtual address space uses 4 KB ($2^{12}$ bytes) pages. How many bits are used for the Virtual Page Number (VPN)?',
      options: [],
      correctAnswer: { numericValue: 20, tolerance: 0 },
      marks: 4,
      negativeMarks: 0,
      difficulty: 'MEDIUM',
      subject: 'Operating Systems',
      tags: ['virtual-memory', 'paging'],
      explanation: 'Page offset uses 12 bits (4 KB = 2^12), leaving 32 - 12 = 20 bits for the VPN.',
    },
    {
      type: 'NUMERIC',
      text: 'If a TLB hit takes 10 ns, a physical memory access takes 100 ns, and the TLB hit rate is 90% (0.90), what is the Effective Access Time (EAT) in nanoseconds for a single-level page table?',
      options: [],
      correctAnswer: { numericValue: 120, tolerance: 0.5 },
      marks: 5,
      negativeMarks: 0,
      difficulty: 'MEDIUM',
      subject: 'Operating Systems',
      tags: ['virtual-memory', 'tlb'],
      explanation: 'EAT = 0.90 * (10 + 100) + 0.10 * (10 + 100 + 100) = 99 + 21 = 120 ns.',
    },
    {
      type: 'NUMERIC',
      text: 'Using Amdahl’s Law, if 80% of a program can be parallelized across 4 CPU cores with zero synchronization overhead, what is the maximum theoretical speedup? (Round to 2 decimal places)',
      options: [],
      correctAnswer: { numericValue: 2.5, tolerance: 0.05 },
      marks: 5,
      negativeMarks: 0,
      difficulty: 'MEDIUM',
      subject: 'Operating Systems',
      tags: ['concurrency', 'performance'],
      explanation: 'Speedup = 1 / ((1 - 0.8) + 0.8 / 4) = 1 / (0.2 + 0.2) = 2.50x.',
    },
    {
      type: 'NUMERIC',
      text: 'How many edges does a complete undirected graph $K_{12}$ with 12 vertices have?',
      options: [],
      correctAnswer: { numericValue: 66, tolerance: 0 },
      marks: 3,
      negativeMarks: 0,
      difficulty: 'EASY',
      subject: 'Algorithms',
      tags: ['graphs', 'combinatorics'],
      explanation: 'K_n has n(n-1)/2 edges. For n = 12: 12 * 11 / 2 = 66.',
    },
    {
      type: 'NUMERIC',
      text: 'A hash table of size 16 uses open addressing with linear probing. If 12 keys are currently stored, what is the load factor $\\alpha$?',
      options: [],
      correctAnswer: { numericValue: 0.75, tolerance: 0.01 },
      marks: 3,
      negativeMarks: 0,
      difficulty: 'EASY',
      subject: 'Data Structures',
      tags: ['hashing'],
      explanation: 'Load factor α = n / m = 12 / 16 = 0.75.',
    },

    // 34-37: SHORT_TEXT (exact / keyword match)
    {
      type: 'SHORT_TEXT',
      text: 'Name the classical graph algorithm that computes shortest paths from a single source even when the graph contains negative-weight edges (and detects negative cycles).',
      options: [],
      correctAnswer: {
        acceptedTexts: ['Bellman-Ford', 'Bellman Ford', 'Bellman-Ford algorithm', 'Bellman Ford algorithm'],
        keywords: ['bellman', 'ford'],
        caseSensitive: false,
      },
      marks: 4,
      negativeMarks: 0,
      difficulty: 'EASY',
      subject: 'Algorithms',
      tags: ['graphs', 'shortest-path'],
      explanation: 'The Bellman-Ford algorithm relaxes all edges V - 1 times in O(VE) time and detects negative cycles on the V-th pass.',
    },
    {
      type: 'SHORT_TEXT',
      text: 'What OS scheduling pathology occurs when a high-priority task waits on a lock held by a low-priority task that is preempted by a medium-priority task?',
      options: [],
      correctAnswer: {
        acceptedTexts: ['Priority Inversion'],
        keywords: ['priority', 'inversion'],
        caseSensitive: false,
      },
      marks: 4,
      negativeMarks: 0,
      difficulty: 'MEDIUM',
      subject: 'Operating Systems',
      tags: ['scheduling', 'concurrency'],
      explanation: 'Priority inversion is mitigated using priority inheritance or priority ceiling protocols.',
    },
    {
      type: 'SHORT_TEXT',
      text: 'What two properties must a problem exhibit in order to be solved efficiently via Dynamic Programming?',
      options: [],
      correctAnswer: {
        acceptedTexts: ['Optimal substructure and overlapping subproblems'],
        keywords: ['optimal substructure', 'overlapping subproblems'],
        caseSensitive: false,
      },
      marks: 4,
      negativeMarks: 0,
      difficulty: 'MEDIUM',
      subject: 'Algorithms',
      tags: ['dp', 'optimization'],
      explanation: 'Dynamic Programming relies on Optimal Substructure and Overlapping Subproblems.',
    },
    {
      type: 'SHORT_TEXT',
      text: 'Which database recovery technique writes modification records to sequential stable storage BEFORE flushing dirty data pages to disk?',
      options: [],
      correctAnswer: {
        acceptedTexts: ['Write-Ahead Logging', 'WAL', 'Write Ahead Logging'],
        keywords: ['write', 'ahead', 'log'],
        caseSensitive: false,
      },
      marks: 4,
      negativeMarks: 0,
      difficulty: 'MEDIUM',
      subject: 'Database Systems',
      tags: ['transactions', 'durability'],
      explanation: 'Write-Ahead Logging (WAL) guarantees atomicity and durability across crashes.',
    },

    // 38-40: ESSAY (manual grading with rubric)
    {
      type: 'ESSAY',
      text: 'Compare and contrast **B+ Trees** and **Log-Structured Merge (LSM) Trees** as storage engines for write-heavy versus read-heavy workloads. Discuss write amplification, read amplification, compaction trade-offs, and give one real-world database example of each.',
      options: [],
      correctAnswer: {
        rubric:
          '10 marks total: (3) Accurate structural contrast of B+ Tree in-place page updates vs LSM memtable/SSTable append-only writes; (3) Clear analysis of write vs read amplification and compaction overhead; (2) Concrete workload recommendations; (2) Valid examples (e.g., PostgreSQL/InnoDB for B+ Tree; RocksDB/Cassandra/LevelDB for LSM).',
      },
      marks: 10,
      negativeMarks: 0,
      difficulty: 'HARD',
      subject: 'Database Systems',
      tags: ['storage-engines', 'trees', 'indexing'],
      explanation: 'B+ Trees optimize predictable point/range reads with higher random write amplification; LSM Trees convert random writes into sequential SSTable flushes at the cost of background compaction and read amplification mitigated by Bloom filters.',
    },
    {
      type: 'ESSAY',
      text: 'Explain how **Banker’s Algorithm** avoids deadlock in an operating system, and discuss why general-purpose operating systems (such as Linux or Windows) typically prefer deadlock ignorance or detection over strict deadlock avoidance.',
      options: [],
      correctAnswer: {
        rubric:
          '10 marks total: (4) Safe-state definition and Need/Allocation/Available check in Banker’s Algorithm; (3) Practical limitations (advance knowledge of max resource claims, fixed process/resource counts, O(m*n^2) overhead); (3) Trade-offs explaining why general-purpose OS kernels favor lock ordering, timeouts, or Ostrich approach.',
      },
      marks: 10,
      negativeMarks: 0,
      difficulty: 'HARD',
      subject: 'Operating Systems',
      tags: ['deadlock', 'concurrency'],
      explanation: 'Banker’s algorithm requires processes to declare maximum resource needs up front and incurs runtime overhead per allocation, which is impractical for dynamic workloads.',
    },
    {
      type: 'ESSAY',
      text: 'Design an algorithm to detect whether a directed graph contains a cycle and explain how your approach can be extended to find all Strongly Connected Components (SCCs). Analyze both time and space complexity.',
      options: [],
      correctAnswer: {
        rubric:
          '10 marks total: (3) Correct cycle detection via 3-color DFS (white/gray/black back-edge detection) or Kahn’s topological sort; (4) Clear extension to Kosaraju’s or Tarjan’s SCC algorithm; (3) Accurate O(V + E) time and O(V) auxiliary space complexity proof.',
      },
      marks: 10,
      negativeMarks: 0,
      difficulty: 'HARD',
      subject: 'Algorithms',
      tags: ['graphs', 'dfs', 'scc'],
      explanation: 'Three-color DFS detects back edges in O(V+E); Tarjan’s single-pass low-link stack or Kosaraju’s two-pass transposed DFS partitions vertices into SCCs in O(V+E).',
    },
  ];

  const questions: Question[] = rawQuestions.map((q, idx) => ({
    ...q,
    id: `q-${String(idx + 1).padStart(2, '0')}`,
    authorId: 'usr-teacher-1',
    imageKey: null,
    isArchived: false,
    createdAt: iso(-(50 - idx) * 86400_000),
  }));

  // Exam 1: LIVE NOW — CS301 Data Structures & Algorithms Midterm
  const examLive: Exam = {
    id: 'exam-dsa-live',
    ownerId: 'usr-teacher-1',
    title: 'CS301: Data Structures & Algorithms Midterm',
    subject: 'Algorithms & Data Structures',
    instructions:
      'Answer all questions carefully. Section A contains auto-graded objective items with negative marking on incorrect MCQ choices. Section B contains applied numeric, short-text, and a rubric-graded essay. Do not switch tabs or exit fullscreen once the timer begins.',
    accessCode: null,
    startsAt: iso(-2 * 3600_000),
    endsAt: iso(7 * 86400_000),
    durationMinutes: 60,
    maxAttempts: 2,
    passPercent: 50,
    resultPolicy: 'INSTANT',
    resultsReleased: true,
    showAnswersAfterResult: true,
    showExplanationsAfterResult: true,
    shuffleQuestions: true,
    shuffleOptions: true,
    status: 'PUBLISHED',
    proctorConfig: { ...PROCTOR_PRESETS.MEDIUM, maxViolations: 5, snapshotIntervalSec: 30 },
    sections: [
      {
        id: 'sec-dsa-a',
        examId: 'exam-dsa-live',
        title: 'Section A: Objective Foundations',
        order: 0,
        timeLimitMinutes: null,
        allowBack: true,
        questions: [
          { id: 'eq-dsa-1', sectionId: 'sec-dsa-a', questionId: 'q-01', pool: null, marksOverride: null, order: 0 },
          { id: 'eq-dsa-2', sectionId: 'sec-dsa-a', questionId: 'q-02', pool: null, marksOverride: null, order: 1 },
          { id: 'eq-dsa-3', sectionId: 'sec-dsa-a', questionId: 'q-15', pool: null, marksOverride: null, order: 2 },
          { id: 'eq-dsa-4', sectionId: 'sec-dsa-a', questionId: 'q-22', pool: null, marksOverride: null, order: 3 },
          {
            id: 'eq-dsa-5',
            sectionId: 'sec-dsa-a',
            questionId: null,
            pool: { tags: ['trees', 'graphs', 'sorting'], difficulty: 'MEDIUM', count: 2 },
            marksOverride: null,
            order: 4,
          },
        ],
      },
      {
        id: 'sec-dsa-b',
        examId: 'exam-dsa-live',
        title: 'Section B: Quantitative & Analytical Design',
        order: 1,
        timeLimitMinutes: null,
        allowBack: true,
        questions: [
          { id: 'eq-dsa-6', sectionId: 'sec-dsa-b', questionId: 'q-28', pool: null, marksOverride: null, order: 0 },
          { id: 'eq-dsa-7', sectionId: 'sec-dsa-b', questionId: 'q-34', pool: null, marksOverride: null, order: 1 },
          { id: 'eq-dsa-8', sectionId: 'sec-dsa-b', questionId: 'q-40', pool: null, marksOverride: null, order: 2 },
        ],
      },
    ],
    createdAt: iso(-10 * 86400_000),
  };

  // Exam 2: FINISHED — CS204 Operating Systems & Concurrency Final (populated with attempts, analytics, grading, re-evals)
  const examClosed: Exam = {
    id: 'exam-os-final',
    ownerId: 'usr-teacher-1',
    title: 'CS204: Operating Systems & Concurrency Final',
    subject: 'Operating Systems',
    instructions:
      'Comprehensive final covering virtual memory, CPU scheduling, synchronization primitives, and deadlock avoidance. Review all answers before final submission.',
    accessCode: null,
    startsAt: iso(-6 * 86400_000),
    endsAt: iso(-2 * 86400_000),
    durationMinutes: 75,
    maxAttempts: 1,
    passPercent: 50,
    resultPolicy: 'MANUAL_RELEASE',
    resultsReleased: true,
    showAnswersAfterResult: true,
    showExplanationsAfterResult: true,
    shuffleQuestions: true,
    shuffleOptions: true,
    status: 'CLOSED',
    proctorConfig: { ...PROCTOR_PRESETS.HIGH, maxViolations: 4, snapshotIntervalSec: 25 },
    sections: [
      {
        id: 'sec-os-a',
        examId: 'exam-os-final',
        title: 'Part 1: Systems Theory & Memory',
        order: 0,
        timeLimitMinutes: null,
        allowBack: true,
        questions: [
          { id: 'eq-os-1', sectionId: 'sec-os-a', questionId: 'q-07', pool: null, marksOverride: null, order: 0 },
          { id: 'eq-os-2', sectionId: 'sec-os-a', questionId: 'q-08', pool: null, marksOverride: null, order: 1 },
          { id: 'eq-os-3', sectionId: 'sec-os-a', questionId: 'q-09', pool: null, marksOverride: null, order: 2 },
          { id: 'eq-os-4', sectionId: 'sec-os-a', questionId: 'q-14', pool: null, marksOverride: null, order: 3 },
          { id: 'eq-os-5', sectionId: 'sec-os-a', questionId: 'q-17', pool: null, marksOverride: null, order: 4 },
          { id: 'eq-os-6', sectionId: 'sec-os-a', questionId: 'q-24', pool: null, marksOverride: null, order: 5 },
        ],
      },
      {
        id: 'sec-os-b',
        examId: 'exam-os-final',
        title: 'Part 2: Calculations & Concurrency Essay',
        order: 1,
        timeLimitMinutes: null,
        allowBack: true,
        questions: [
          { id: 'eq-os-7', sectionId: 'sec-os-b', questionId: 'q-29', pool: null, marksOverride: null, order: 0 },
          { id: 'eq-os-8', sectionId: 'sec-os-b', questionId: 'q-30', pool: null, marksOverride: null, order: 1 },
          { id: 'eq-os-9', sectionId: 'sec-os-b', questionId: 'q-35', pool: null, marksOverride: null, order: 2 },
          { id: 'eq-os-10', sectionId: 'sec-os-b', questionId: 'q-39', pool: null, marksOverride: null, order: 3 },
        ],
      },
    ],
    createdAt: iso(-20 * 86400_000),
  };

  // Exam 3: UPCOMING — CS410 Distributed Systems Assessment
  const examUpcoming: Exam = {
    id: 'exam-dist-upcoming',
    ownerId: 'usr-teacher-1',
    title: 'CS410: Distributed Systems & Databases Assessment',
    subject: 'Database Systems',
    instructions: 'Covers ACID isolation, WAL recovery, B+ Trees vs LSM Trees, and TCP congestion control.',
    accessCode: 'DIST2026',
    startsAt: iso(2 * 86400_000),
    endsAt: iso(4 * 86400_000),
    durationMinutes: 45,
    maxAttempts: 1,
    passPercent: 55,
    resultPolicy: 'AFTER_WINDOW',
    resultsReleased: false,
    showAnswersAfterResult: true,
    showExplanationsAfterResult: true,
    shuffleQuestions: true,
    shuffleOptions: true,
    status: 'PUBLISHED',
    proctorConfig: { ...PROCTOR_PRESETS.LOW },
    sections: [
      {
        id: 'sec-dist-a',
        examId: 'exam-dist-upcoming',
        title: 'Core Assessment',
        order: 0,
        timeLimitMinutes: null,
        allowBack: true,
        questions: [
          { id: 'eq-d-1', sectionId: 'sec-dist-a', questionId: 'q-10', pool: null, marksOverride: null, order: 0 },
          { id: 'eq-d-2', sectionId: 'sec-dist-a', questionId: 'q-11', pool: null, marksOverride: null, order: 1 },
          { id: 'eq-d-3', sectionId: 'sec-dist-a', questionId: 'q-19', pool: null, marksOverride: null, order: 2 },
          { id: 'eq-d-4', sectionId: 'sec-dist-a', questionId: 'q-37', pool: null, marksOverride: null, order: 3 },
          { id: 'eq-d-5', sectionId: 'sec-dist-a', questionId: 'q-38', pool: null, marksOverride: null, order: 4 },
        ],
      },
    ],
    createdAt: iso(-3 * 86400_000),
  };

  const exams = [examLive, examClosed, examUpcoming];

  const examAssignments: ExamAssignment[] = [
    { id: 'ea-1', examId: 'exam-dsa-live', batchId: 'batch-cse-a', userId: null },
    { id: 'ea-2', examId: 'exam-dsa-live', batchId: 'batch-cse-b', userId: null },
    { id: 'ea-3', examId: 'exam-os-final', batchId: 'batch-cse-a', userId: null },
    { id: 'ea-4', examId: 'exam-os-final', batchId: 'batch-cse-b', userId: null },
    { id: 'ea-5', examId: 'exam-dist-upcoming', batchId: 'batch-cse-a', userId: null },
  ];

  // Accommodations: Student 2 has extra time + camera/mic waiver (alternative arrangement path)
  const accommodations: Accommodation[] = [
    {
      id: 'acc-1',
      examId: 'exam-dsa-live',
      userId: 'usr-student-2',
      extraTimePercent: 25,
      waiveWebcam: true,
      waiveMicrophone: true,
      waiveFullscreen: false,
      allowBreaks: true,
      notes: 'Approved disability office accommodation: +25% time and camera/mic sensory exemption.',
    },
  ];

  const attempts: Attempt[] = [];
  const answers: Answer[] = [];
  const proctorEvents: ProctorEvent[] = [];
  const snapshots: Snapshot[] = [];
  const proctorActions: ProctorAction[] = [];
  const reEvaluations: ReEvaluation[] = [];

  const qById = new Map(questions.map((q) => [q.id, q]));

  // 1) Seed 3 LIVE ACTIVE attempts on exam-dsa-live (students 3, 4, 5) so Proctor Live Dashboard is immediately alive!
  const liveSeedConfigs = [
    {
      userId: 'usr-student-3',
      minutesAgo: 18,
      currentQ: 4,
      snapUrl: SNAPSHOT_FOCUSED,
      events: [{ type: 'FACE_OFF_CENTER' as const, confidence: 0.72, qNo: 2 }],
      flagged: false,
    },
    {
      userId: 'usr-student-4',
      minutesAgo: 26,
      currentQ: 6,
      snapUrl: SNAPSHOT_AWAY,
      events: [
        { type: 'TAB_SWITCH' as const, confidence: 1.0, qNo: 3 },
        { type: 'LOOKING_AWAY' as const, confidence: 0.88, qNo: 5 },
        { type: 'WINDOW_BLUR' as const, confidence: 1.0, qNo: 5 },
      ],
      flagged: true,
    },
    {
      userId: 'usr-student-5',
      minutesAgo: 34,
      currentQ: 7,
      snapUrl: SNAPSHOT_MULTI,
      events: [
        { type: 'MULTIPLE_FACES' as const, confidence: 0.94, qNo: 4 },
        { type: 'TAB_SWITCH' as const, confidence: 1.0, qNo: 5 },
        { type: 'COPY_PASTE_ATTEMPT' as const, confidence: 1.0, qNo: 6 },
        { type: 'FULLSCREEN_EXIT' as const, confidence: 1.0, qNo: 7 },
      ],
      flagged: true,
    },
  ];

  liveSeedConfigs.forEach((cfg, idx) => {
    const attemptId = `att-live-${idx + 1}`;
    const seed = `seed-live-${cfg.userId}-1`;
    const paper = generateFrozenPaper(examLive, questions, seed);
    const startedAt = iso(-cfg.minutesAgo * 60_000);
    const deadlineAt = iso((examLive.durationMinutes - cfg.minutesAgo) * 60_000);
    const risk = calculateRiskScore(cfg.events);

    const snapId = `snap-live-${idx + 1}`;
    snapshots.push({
      id: snapId,
      attemptId,
      objectKey: `snapshots/${attemptId}/${snapId}.jpg`,
      url: cfg.snapUrl,
      flagged: cfg.flagged,
      reason: cfg.flagged ? cfg.events[0].type : undefined,
      createdAt: iso(-90_000),
    });

    cfg.events.forEach((ev, evIdx) => {
      proctorEvents.push({
        id: `pev-live-${idx + 1}-${evIdx + 1}`,
        attemptId,
        type: ev.type,
        severity: ev.type === 'MULTIPLE_FACES' || ev.type === 'TAB_SWITCH' || ev.type === 'FULLSCREEN_EXIT' ? 'HIGH' : ev.type === 'FACE_OFF_CENTER' ? 'LOW' : 'MEDIUM',
        confidence: ev.confidence,
        metadata: { durationSec: ev.type === 'TAB_SWITCH' ? 14 : 6, source: 'browser-monitor' },
        questionNo: ev.qNo,
        snapshotId: evIdx === 0 ? snapId : null,
        createdAt: iso(-(cfg.minutesAgo - evIdx * 4) * 60_000),
      });
    });

    attempts.push({
      id: attemptId,
      examId: examLive.id,
      userId: cfg.userId,
      attemptNo: 1,
      seed,
      status: 'ACTIVE',
      startedAt,
      deadlineAt,
      submittedAt: null,
      pausedAt: null,
      pausedMs: 0,
      extraMs: 0,
      paperJson: paper,
      score: null,
      maxScore: paper.maxScore,
      riskScore: risk.score,
      violationCount: risk.violationCount,
      reviewStatus: 'NONE',
      reviewComment: null,
      reviewedBy: null,
      reviewedAt: null,
      consentAt: startedAt,
      systemCheckResult: { browser: true, camera: true, face: true, microphone: true, fullscreen: true, networkMbps: 42 },
      receiptId: null,
      ip: `10.24.0.${10 + idx}`,
      userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 14_5) Chrome/126.0',
      activeSessionToken: `sess-live-${idx + 1}`,
      currentQuestionNo: cfg.currentQ,
      lastHeartbeatAt: iso(-4_000),
    });

    // Seed partial answers for active attempts
    paper.questions.slice(0, cfg.currentQ - 1).forEach((fq, qIdx) => {
      const canonical = qById.get(fq.questionId)!;
      answers.push({
        id: `ans-live-${idx + 1}-${qIdx + 1}`,
        attemptId,
        questionId: fq.questionId,
        response:
          canonical.type === 'SINGLE_MCQ'
            ? { optionId: canonical.options[0]?.id }
            : canonical.type === 'TRUE_FALSE'
            ? { booleanValue: true }
            : canonical.type === 'NUMERIC'
            ? { numericValue: 63 }
            : { textValue: 'Work in progress...' },
        markedForReview: qIdx === 1,
        visited: true,
        timeSpentMs: 85_000 + qIdx * 12_000,
        awardedMarks: null,
        autoGraded: false,
        graderId: null,
        feedback: null,
        gradedAt: null,
        gradeHistory: [],
      });
    });
  });

  // 2) Seed 8 COMPLETED attempts on exam-os-final (students 1..8) for rich analytics, grading queue, similarity, PDF/CSV exports
  const finishedProfiles = [
    { userId: 'usr-student-1', acc: 0.92, mins: 54, essayMarks: 9, events: [], review: 'CLEARED' as const },
    { userId: 'usr-student-2', acc: 0.85, mins: 61, essayMarks: 8, events: [{ type: 'WINDOW_BLUR' as const, confidence: 0.9 }], review: 'CLEARED' as const },
    { userId: 'usr-student-3', acc: 0.72, mins: 68, essayMarks: 7, events: [{ type: 'LOOKING_AWAY' as const, confidence: 0.85 }], review: 'CLEARED' as const },
    { userId: 'usr-student-4', acc: 0.42, mins: 49, essayMarks: null, events: [{ type: 'TAB_SWITCH' as const, confidence: 1 }, { type: 'LOOKING_AWAY' as const, confidence: 0.9 }, { type: 'COPY_PASTE_ATTEMPT' as const, confidence: 1 }], review: 'SUSPICIOUS' as const, mirrorWrong: true },
    { userId: 'usr-student-5', acc: 0.42, mins: 51, essayMarks: null, events: [{ type: 'MULTIPLE_FACES' as const, confidence: 0.96 }, { type: 'TAB_SWITCH' as const, confidence: 1 }, { type: 'FULLSCREEN_EXIT' as const, confidence: 1 }], review: 'NONE' as const, mirrorWrong: true },
    { userId: 'usr-student-6', acc: 0.95, mins: 58, essayMarks: 9.5, events: [], review: 'CLEARED' as const },
    { userId: 'usr-student-7', acc: 0.65, mins: 70, essayMarks: 6.5, events: [{ type: 'AUDIO_SPIKE' as const, confidence: 0.78 }], review: 'CLEARED' as const },
    { userId: 'usr-student-8', acc: 0.35, mins: 74, essayMarks: 4, events: [{ type: 'NO_FACE' as const, confidence: 0.91 }, { type: 'TAB_SWITCH' as const, confidence: 1 }], review: 'NONE' as const },
  ];

  finishedProfiles.forEach((prof, idx) => {
    const attemptId = `att-os-${idx + 1}`;
    const seed = `seed-os-${prof.userId}-1`;
    const paper = generateFrozenPaper(examClosed, questions, seed);
    const startedAt = iso(-(4 * 86400_000) + idx * 120_000);
    const submittedAt = new Date(new Date(startedAt).getTime() + prof.mins * 60_000).toISOString();
    const deadlineAt = new Date(new Date(startedAt).getTime() + examClosed.durationMinutes * 60_000).toISOString();
    const risk = calculateRiskScore(prof.events);

    let totalScore = 0;

    paper.questions.forEach((fq, qIdx) => {
      const canonical = qById.get(fq.questionId)!;
      const shouldBeRight = prof.mirrorWrong ? qIdx % 3 === 0 : (qIdx * 17 + idx * 7) % 100 < prof.acc * 100;

      let response: Answer['response'] = null;
      if (canonical.type === 'SINGLE_MCQ') {
        const wrongOpt = canonical.options.find((o) => o.id !== canonical.correctAnswer.optionId)!;
        response = { optionId: shouldBeRight ? canonical.correctAnswer.optionId : wrongOpt.id };
      } else if (canonical.type === 'MULTI_MCQ') {
        const correctIds = canonical.correctAnswer.optionIds ?? [];
        const wrongOpt = canonical.options.find((o) => !correctIds.includes(o.id))!;
        response = shouldBeRight
          ? { optionIds: correctIds }
          : prof.mirrorWrong
          ? { optionIds: [wrongOpt.id] }
          : { optionIds: [correctIds[0]] };
      } else if (canonical.type === 'TRUE_FALSE') {
        response = { booleanValue: shouldBeRight ? canonical.correctAnswer.booleanValue : !canonical.correctAnswer.booleanValue };
      } else if (canonical.type === 'NUMERIC') {
        response = {
          numericValue: shouldBeRight
            ? canonical.correctAnswer.numericValue
            : (canonical.correctAnswer.numericValue ?? 10) + (prof.mirrorWrong ? 12 : 7),
        };
      } else if (canonical.type === 'SHORT_TEXT') {
        response = {
          textValue: shouldBeRight
            ? canonical.correctAnswer.acceptedTexts?.[0] ?? 'Priority Inversion'
            : prof.mirrorWrong
            ? 'Starvation Lock'
            : 'Thread Blocking',
        };
      } else if (canonical.type === 'ESSAY') {
        response = {
          textValue:
            'Banker’s algorithm checks whether granting a resource request keeps the system in a safe state where a valid completion sequence exists given each process’s declared maximum need. General-purpose kernels like Linux avoid it because applications cannot declare maximum resource demand ahead of time and O(m·n^2) safety checks on every allocation would severely degrade throughput. Instead, kernels enforce lock ordering hierarchies and timeouts.',
        };
      }

      const graded = gradeQuestionResponse(canonical, response, fq.marks);
      let awarded = graded.awardedMarks;
      let graderId: string | null = null;
      let feedback: string | null = graded.feedback;
      let gradedAt: string | null = graded.autoGraded ? submittedAt : null;

      if (canonical.type === 'ESSAY' && prof.essayMarks !== null) {
        awarded = prof.essayMarks;
        graderId = 'usr-teacher-1';
        feedback = 'Clear explanation of safe-state verification and practical kernel trade-offs.';
        gradedAt = iso(-3 * 86400_000);
      }

      if (awarded !== null) {
        totalScore += awarded;
      }

      const ansId = `ans-os-${idx + 1}-${qIdx + 1}`;
      answers.push({
        id: ansId,
        attemptId,
        questionId: fq.questionId,
        response,
        markedForReview: false,
        visited: true,
        timeSpentMs: (180 + qIdx * 45 + idx * 15) * 1000,
        awardedMarks: awarded,
        autoGraded: graded.autoGraded,
        graderId,
        feedback,
        gradedAt,
        gradeHistory:
          canonical.type === 'ESSAY' && prof.essayMarks !== null
            ? [
                {
                  previousMarks: null,
                  newMarks: prof.essayMarks,
                  graderId: 'usr-teacher-1',
                  graderName: 'Prof. Marcus Chen',
                  reason: 'Initial rubric grading',
                  timestamp: iso(-3 * 86400_000),
                },
              ]
            : [],
      });

      // Seed 1 pending re-evaluation request on Student 1's essay
      if (idx === 0 && canonical.type === 'ESSAY') {
        reEvaluations.push({
          id: 'reeval-1',
          answerId: ansId,
          attemptId,
          examId: examClosed.id,
          questionId: fq.questionId,
          studentId: prof.userId,
          studentName: studentNames[0],
          reason: 'I explicitly covered both O(m·n^2) complexity and Linux lock ordering hierarchies; requesting review for the final 1 mark.',
          status: 'PENDING',
          response: null,
          previousMarks: prof.essayMarks,
          newMarks: null,
          resolvedBy: null,
          createdAt: iso(-2 * 86400_000),
          resolvedAt: null,
        });
      }
    });

    const snapId = `snap-os-${idx + 1}`;
    snapshots.push({
      id: snapId,
      attemptId,
      objectKey: `snapshots/${attemptId}/${snapId}.jpg`,
      url: prof.events.some((e) => e.type === 'MULTIPLE_FACES')
        ? SNAPSHOT_MULTI
        : prof.events.length > 0
        ? SNAPSHOT_AWAY
        : SNAPSHOT_FOCUSED,
      flagged: prof.events.length > 1,
      reason: prof.events[0]?.type,
      createdAt: new Date(new Date(startedAt).getTime() + 20 * 60_000).toISOString(),
    });

    prof.events.forEach((ev, evIdx) => {
      proctorEvents.push({
        id: `pev-os-${idx + 1}-${evIdx + 1}`,
        attemptId,
        type: ev.type,
        severity: ev.type === 'MULTIPLE_FACES' || ev.type === 'TAB_SWITCH' || ev.type === 'FULLSCREEN_EXIT' ? 'HIGH' : 'MEDIUM',
        confidence: ev.confidence,
        metadata: { elapsedMinutes: 15 + evIdx * 14 },
        questionNo: 3 + evIdx * 2,
        snapshotId: evIdx === 0 ? snapId : null,
        createdAt: new Date(new Date(startedAt).getTime() + (15 + evIdx * 14) * 60_000).toISOString(),
      });
    });

    attempts.push({
      id: attemptId,
      examId: examClosed.id,
      userId: prof.userId,
      attemptNo: 1,
      seed,
      status: 'SUBMITTED',
      startedAt,
      deadlineAt,
      submittedAt,
      pausedAt: null,
      pausedMs: 0,
      extraMs: 0,
      paperJson: paper,
      score: Math.round(totalScore * 100) / 100,
      maxScore: paper.maxScore,
      riskScore: risk.score,
      violationCount: risk.violationCount,
      reviewStatus: prof.review,
      reviewComment:
        prof.review === 'CLEARED'
          ? 'Reviewed snapshots and timeline; nominal session.'
          : prof.review === 'SUSPICIOUS'
          ? 'Repeated tab switches and off-screen gaze during Part 2; flagged for academic integrity board.'
          : null,
      reviewedBy: prof.review === 'NONE' ? null : 'usr-proctor-1',
      reviewedAt: prof.review === 'NONE' ? null : iso(-2 * 86400_000),
      consentAt: startedAt,
      systemCheckResult: { browser: true, camera: true, face: true, microphone: true, fullscreen: true, networkMbps: 38 },
      receiptId: `EG-${crypto.createHash('sha256').update(attemptId).digest('hex').slice(0, 8).toUpperCase()}`,
      ip: `10.24.1.${20 + idx}`,
      userAgent: 'Mozilla/5.0 Chrome/126.0',
      activeSessionToken: `sess-os-${idx + 1}`,
      currentQuestionNo: paper.questions.length,
      lastHeartbeatAt: submittedAt,
    });
  });

  proctorActions.push({
    id: 'pact-1',
    attemptId: 'att-live-3',
    proctorId: 'usr-proctor-1',
    proctorName: 'Nadia Kowalski',
    action: 'WARN',
    payload: { message: 'Second person detected in camera frame. Please ensure your testing room is private.' },
    createdAt: iso(-6 * 60_000),
  });

  const auditLogs: AuditLog[] = [
    {
      id: 'aud-1',
      actorId: 'usr-teacher-1',
      actorName: 'Prof. Marcus Chen',
      actorRole: 'TEACHER',
      action: 'EXAM_PUBLISHED',
      entity: 'Exam',
      entityId: examLive.id,
      before: { status: 'DRAFT' },
      after: { status: 'PUBLISHED' },
      ip: '10.24.0.2',
      createdAt: iso(-9 * 86400_000),
    },
    {
      id: 'aud-2',
      actorId: 'usr-teacher-1',
      actorName: 'Prof. Marcus Chen',
      actorRole: 'TEACHER',
      action: 'ACCOMMODATION_GRANTED',
      entity: 'Accommodation',
      entityId: 'acc-1',
      before: null,
      after: { userId: 'usr-student-2', extraTimePercent: 25, waiveWebcam: true },
      ip: '10.24.0.2',
      createdAt: iso(-5 * 86400_000),
    },
    {
      id: 'aud-3',
      actorId: 'usr-proctor-1',
      actorName: 'Nadia Kowalski',
      actorRole: 'PROCTOR',
      action: 'PROCTOR_WARN',
      entity: 'Attempt',
      entityId: 'att-live-3',
      before: null,
      after: { message: 'Second person detected in camera frame.' },
      ip: '10.24.0.3',
      createdAt: iso(-6 * 60_000),
    },
    {
      id: 'aud-4',
      actorId: 'usr-teacher-1',
      actorName: 'Prof. Marcus Chen',
      actorRole: 'TEACHER',
      action: 'RESULTS_RELEASED',
      entity: 'Exam',
      entityId: examClosed.id,
      before: { resultsReleased: false },
      after: { resultsReleased: true },
      ip: '10.24.0.2',
      createdAt: iso(-2 * 86400_000),
    },
  ];

  const settings: SystemSettings = {
    institutionName: 'ExamGuard University Assessment Center',
    logoText: 'ExamGuard',
    retentionDays: 30,
    graceWindowSeconds: 15,
    allowStudentSelfRegistration: true,
    requireAdminApprovalForRegistration: false,
    defaultProctorPreset: 'MEDIUM',
    emailTemplates: {
      resultReleasedSubject: '[ExamGuard] Your results for {{examTitle}} are now available',
      resultReleasedBody: 'Hello {{studentName}}, your results for {{examTitle}} have been released. Sign in to view your report card.',
      passwordResetSubject: '[ExamGuard] Password Reset Instructions',
    },
  };

  return {
    users,
    batches,
    batchMembers,
    questions,
    exams,
    examAssignments,
    accommodations,
    attempts,
    answers,
    proctorEvents,
    snapshots,
    proctorActions,
    reEvaluations,
    auditLogs,
    settings,
    refreshTokens: {},
    passwordResetTokens: {},
  };
}
