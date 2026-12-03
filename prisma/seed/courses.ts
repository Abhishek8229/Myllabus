// Starter catalog for fresh installs, written by `pnpm db:seed`.
//
// Every source URL below was fetched on the retrieval date and returned the quoted text, so no
// link is invented (AGENTS.md invariant 1). Each `excerpt` is a short verbatim excerpt of that
// page, rewrapped into paragraphs, from permissively licensed documentation (the license is
// stored with the lesson and shown next to "Open Original Source"). Quiz evidence quotes the
// excerpt verbatim, and the seed refuses to run if any evidence is missing from it.
//
// The two videos were verified through YouTube oEmbed, which returns the title and channel but
// not the transcript or duration, so they are METADATA_ONLY with an estimated length. A real
// generation of the same topic produces full snapshots through the ingestion pipeline.

export const retrievedAt = "2026-12-03T00:00:00.000Z";

export type SourceType = "WEB_ARTICLE" | "YOUTUBE_VIDEO" | "GITHUB_README";
/** [prompt, correct answer, three wrong answers, verbatim evidence from the excerpt] */
export type SeedQuestion = [
  prompt: string,
  answer: string,
  distractors: [string, string, string],
  evidence: string,
];

export interface SeedLesson {
  key: string;
  title: string;
  summary: string;
  objectives: string[];
  /** Estimated study time for the whole source, not only the excerpt. */
  minutes: number;
  source: {
    type: SourceType;
    url: string;
    title: string;
    author: string;
    /** SPDX identifier, or null when the provider does not assert one. */
    license: string | null;
    /** YouTube video id or GitHub owner/repo. */
    externalId?: string;
  };
  completeness: "FULL_TEXT" | "METADATA_ONLY";
  excerpt: string[];
  quiz?: SeedQuestion[];
}

export interface SeedCourse {
  slug: string;
  title: string;
  summary: string;
  topic: string;
  level: "BEGINNER" | "INTERMEDIATE" | "ADVANCED";
  tags: string[];
  modules: { title: string; lessons: SeedLesson[] }[];
  /** [prerequisite, dependent] lesson keys. */
  edges: [string, string][];
}

const pgDocs = {
  author: "The PostgreSQL Global Development Group",
  license: "PostgreSQL",
};
const rustBook = { author: "The Rust Project", license: "MIT OR Apache-2.0" };
const mdn = { author: "MDN contributors", license: "CC-BY-SA-2.5" };
const sklearnDocs = {
  author: "scikit-learn developers",
  license: "BSD-3-Clause",
};

const postgres: SeedCourse = {
  slug: "seed-postgresql-query-performance",
  title: "PostgreSQL query performance",
  summary:
    "Read query plans, see how the planner estimates rows, choose the right index type, keep tables healthy with vacuum and add vector search with pgvector.",
  topic: "PostgreSQL query performance",
  level: "INTERMEDIATE",
  tags: ["postgresql", "databases", "performance", "sql"],
  modules: [
    {
      title: "How the planner decides",
      lessons: [
        {
          key: "explain-basics",
          title: "Reading EXPLAIN output",
          summary:
            "EXPLAIN shows the plan tree the planner chose, with cost estimates for every node.",
          objectives: [
            "Read the plan tree that EXPLAIN prints",
            "Explain how node costs add up to the plan cost",
          ],
          minutes: 25,
          source: {
            type: "WEB_ARTICLE",
            url: "https://www.postgresql.org/docs/current/using-explain.html",
            title: "14.1. Using EXPLAIN",
            ...pgDocs,
          },
          completeness: "FULL_TEXT",
          excerpt: [
            "PostgreSQL devises a query plan for each query it receives. Choosing the right plan to match the query structure and the properties of the data is absolutely critical for good performance, so the system includes a complex planner that tries to choose good plans. You can use the EXPLAIN command to see what query plan the planner creates for any query.",
            "The structure of a query plan is a tree of plan nodes. Nodes at the bottom level of the tree are scan nodes: they return raw rows from a table. There are different types of scan nodes for different table access methods: sequential scans, index scans, and bitmap index scans.",
            "The output of EXPLAIN has one line for each node in the plan tree, showing the basic node type plus the cost estimates that the planner made for the execution of that plan node. Additional lines might appear, indented from the node's summary line, to show additional properties of the node. The very first line (the summary line for the topmost node) has the estimated total execution cost for the plan; it is this number that the planner seeks to minimize.",
            "It's important to understand that the cost of an upper-level node includes the cost of all its child nodes.",
          ],
          quiz: [
            [
              "What does PostgreSQL devise for each query it receives?",
              "A query plan",
              ["A new index", "A statistics sample", "A vacuum schedule"],
              "PostgreSQL devises a query plan for each query it receives.",
            ],
            [
              "Which command shows the plan the planner creates for a query?",
              "EXPLAIN",
              ["ANALYZE", "VACUUM", "CREATE INDEX"],
              "You can use the EXPLAIN command to see what query plan the planner creates for any query.",
            ],
            [
              "What do the scan nodes at the bottom of a plan tree return?",
              "Raw rows from a table",
              [
                "Sorted aggregates",
                "Index definitions",
                "Planner cost settings",
              ],
              "Nodes at the bottom level of the tree are scan nodes: they return raw rows from a table.",
            ],
            [
              "Which number does the planner try to minimize?",
              "The estimated total execution cost on the first line",
              [
                "The number of scan nodes",
                "The width of each output row",
                "The start-up cost of the last node",
              ],
              "The very first line (the summary line for the topmost node) has the estimated total execution cost for the plan; it is this number that the planner seeks to minimize.",
            ],
            [
              "What does the cost of an upper-level node include?",
              "The cost of all its child nodes",
              [
                "Only the work done by that node",
                "The time spent parsing the query",
                "The cost of its sibling nodes",
              ],
              "It's important to understand that the cost of an upper-level node includes the cost of all its child nodes.",
            ],
          ],
        },
        {
          key: "planner-statistics",
          title: "Statistics used by the planner",
          summary:
            "Row estimates come from approximate statistics that VACUUM and ANALYZE keep up to date.",
          objectives: [
            "Name where table sizes and value statistics are stored",
            "Explain why row estimates are approximate",
          ],
          minutes: 20,
          source: {
            type: "WEB_ARTICLE",
            url: "https://www.postgresql.org/docs/current/planner-stats.html",
            title: "14.2. Statistics Used by the Planner",
            ...pgDocs,
          },
          completeness: "FULL_TEXT",
          excerpt: [
            "As we saw in the previous section, the query planner needs to estimate the number of rows retrieved by a query in order to make good choices of query plans.",
            "One component of the statistics is the total number of entries in each table and index, as well as the number of disk blocks occupied by each table and index. This information is kept in the table pg_class, in the columns reltuples and relpages.",
            "For efficiency reasons, reltuples and relpages are not updated on-the-fly, and so they usually contain somewhat out-of-date values. They are updated by VACUUM, ANALYZE, and a few DDL commands such as CREATE INDEX.",
            "Most queries retrieve only a fraction of the rows in a table, due to WHERE clauses that restrict the rows to be examined. The planner thus needs to make an estimate of the selectivity of WHERE clauses, that is, the fraction of rows that match each condition in the WHERE clause. The information used for this task is stored in the pg_statistic system catalog. Entries in pg_statistic are updated by the ANALYZE and VACUUM ANALYZE commands, and are always approximate even when freshly updated.",
          ],
          quiz: [
            [
              "What does the planner need to estimate to choose good plans?",
              "The number of rows retrieved by a query",
              [
                "The number of connected clients",
                "The size of the write-ahead log",
                "The number of indexes on the server",
              ],
              "the query planner needs to estimate the number of rows retrieved by a query in order to make good choices of query plans",
            ],
            [
              "Where are the entry and disk block counts of each table kept?",
              "In pg_class, in the columns reltuples and relpages",
              [
                "In pg_stat_activity",
                "In the server log file",
                "In each table's primary key index",
              ],
              "This information is kept in the table pg_class, in the columns reltuples and relpages.",
            ],
            [
              "What updates reltuples and relpages?",
              "VACUUM, ANALYZE and a few DDL commands such as CREATE INDEX",
              [
                "Every INSERT, as it happens",
                "Only a server restart",
                "The client driver on connect",
              ],
              "They are updated by VACUUM, ANALYZE, and a few DDL commands such as CREATE INDEX.",
            ],
            [
              "What is the selectivity of a WHERE clause?",
              "The fraction of rows that match each condition",
              [
                "The number of columns in the clause",
                "The time the clause takes to parse",
                "The index the clause must use",
              ],
              "the fraction of rows that match each condition in the WHERE clause",
            ],
            [
              "How accurate are the entries in pg_statistic?",
              "Always approximate, even when freshly updated",
              [
                "Exact after every write",
                "Exact for tables under one million rows",
                "Exact once VACUUM FULL has run",
              ],
              "Entries in pg_statistic are updated by the ANALYZE and VACUUM ANALYZE commands, and are always approximate even when freshly updated.",
            ],
          ],
        },
        {
          key: "index-types",
          title: "Index types",
          summary:
            "B-tree is the default and covers most cases; hash, GIN and others fit specific kinds of query.",
          objectives: [
            "Choose between B-tree, hash and GIN indexes",
            "Describe which comparisons a B-tree supports",
          ],
          minutes: 15,
          source: {
            type: "WEB_ARTICLE",
            url: "https://www.postgresql.org/docs/current/indexes-types.html",
            title: "11.2. Index Types",
            ...pgDocs,
          },
          completeness: "FULL_TEXT",
          excerpt: [
            "PostgreSQL provides several index types: B-tree, Hash, GiST, SP-GiST, GIN, BRIN, and the extension bloom. Each index type uses a different algorithm that is best suited to different types of indexable clauses. By default, the CREATE INDEX command creates B-tree indexes, which fit the most common situations.",
            "B-trees can handle equality and range queries on data that can be sorted into some ordering.",
            "B-tree indexes can also be used to retrieve data in sorted order. This is not always faster than a simple scan and sort, but it is often helpful.",
            "Hash indexes store a 32-bit hash code derived from the value of the indexed column. Hence, such indexes can only handle simple equality comparisons.",
            "GIN indexes are “inverted indexes” which are appropriate for data values that contain multiple component values, such as arrays.",
          ],
          quiz: [
            [
              "Which index type does CREATE INDEX create by default?",
              "B-tree",
              ["Hash", "GIN", "BRIN"],
              "By default, the CREATE INDEX command creates B-tree indexes, which fit the most common situations.",
            ],
            [
              "Which queries can a B-tree index handle?",
              "Equality and range queries on data that can be sorted",
              [
                "Only full-text searches",
                "Only queries without a WHERE clause",
                "Only geometric nearest-neighbor searches",
              ],
              "B-trees can handle equality and range queries on data that can be sorted into some ordering.",
            ],
            [
              "Is retrieving sorted data through a B-tree always faster than scanning and sorting?",
              "No, but it is often helpful",
              [
                "Yes, always",
                "Only for hash-partitioned tables",
                "Only when the table is empty",
              ],
              "This is not always faster than a simple scan and sort, but it is often helpful.",
            ],
            [
              "What comparisons can a hash index handle?",
              "Only simple equality comparisons",
              [
                "Range comparisons",
                "Pattern matching with LIKE",
                "Sorting in descending order",
              ],
              "Hence, such indexes can only handle simple equality comparisons.",
            ],
            [
              "Which values are GIN indexes appropriate for?",
              "Values that contain multiple components, such as arrays",
              [
                "Single integers in increasing order",
                "Values that are always NULL",
                "Columns that are never queried",
              ],
              "appropriate for data values that contain multiple component values, such as arrays",
            ],
          ],
        },
      ],
    },
    {
      title: "Keeping queries fast",
      lessons: [
        {
          key: "routine-vacuuming",
          title: "Routine vacuuming",
          summary:
            "Updates and deletes leave old row versions behind; vacuum reclaims that space and autovacuum usually runs it for you.",
          objectives: [
            "Explain why old row versions remain after an update",
            "Contrast standard VACUUM with VACUUM FULL",
          ],
          minutes: 30,
          source: {
            type: "WEB_ARTICLE",
            url: "https://www.postgresql.org/docs/current/routine-vacuuming.html",
            title: "24.1. Routine Vacuuming",
            ...pgDocs,
          },
          completeness: "FULL_TEXT",
          excerpt: [
            "PostgreSQL databases require periodic maintenance known as vacuuming. For many installations, it is sufficient to let vacuuming be performed by the autovacuum daemon, which is described in Section 24.1.6.",
            "There are two variants of VACUUM: standard VACUUM and VACUUM FULL. VACUUM FULL can reclaim more disk space but runs much more slowly. Also, the standard form of VACUUM can run in parallel with production database operations.",
            "In PostgreSQL, an UPDATE or DELETE of a row does not immediately remove the old version of the row. This approach is necessary to gain the benefits of multiversion concurrency control (MVCC, see Chapter 13): the row version must not be deleted while it is still potentially visible to other transactions.",
            "The standard form of VACUUM removes dead row versions in tables and indexes and marks the space available for future reuse.",
            "The usual goal of routine vacuuming is to do standard VACUUMs often enough to avoid needing VACUUM FULL. The autovacuum daemon attempts to work this way, and in fact will never issue VACUUM FULL.",
          ],
          quiz: [
            [
              "What performs vacuuming in many installations?",
              "The autovacuum daemon",
              ["The query planner", "The client driver", "The WAL writer"],
              "For many installations, it is sufficient to let vacuuming be performed by the autovacuum daemon",
            ],
            [
              "How does VACUUM FULL compare with standard VACUUM?",
              "It can reclaim more disk space but runs much more slowly",
              [
                "It is faster and reclaims less space",
                "It only updates planner statistics",
                "It runs in parallel with all other operations",
              ],
              "VACUUM FULL can reclaim more disk space but runs much more slowly.",
            ],
            [
              "Why does an UPDATE not remove the old row version immediately?",
              "Other transactions may still see it under MVCC",
              [
                "Indexes cannot be updated in place",
                "The row is copied to a backup first",
                "Deletes are only allowed at night",
              ],
              "the row version must not be deleted while it is still potentially visible to other transactions",
            ],
            [
              "What does the standard form of VACUUM do with dead row versions?",
              "Removes them and marks the space available for reuse",
              [
                "Returns all space to the operating system",
                "Moves them into a history table",
                "Compresses them in place",
              ],
              "The standard form of VACUUM removes dead row versions in tables and indexes and marks the space available for future reuse.",
            ],
            [
              "Which command will the autovacuum daemon never issue?",
              "VACUUM FULL",
              ["VACUUM", "ANALYZE", "VACUUM ANALYZE"],
              "The autovacuum daemon attempts to work this way, and in fact will never issue VACUUM FULL.",
            ],
          ],
        },
        {
          key: "vector-search",
          title: "Vector search with pgvector",
          summary:
            "pgvector stores embeddings next to relational data and trades some recall for speed with HNSW indexes.",
          objectives: [
            "Contrast exact and approximate nearest neighbor search",
            "Describe what an HNSW index builds",
          ],
          minutes: 20,
          source: {
            type: "GITHUB_README",
            url: "https://github.com/pgvector/pgvector",
            externalId: "pgvector/pgvector",
            title: "Open-source vector similarity search for Postgres",
            author: "pgvector",
            license: null,
          },
          completeness: "FULL_TEXT",
          excerpt: [
            "Open-source vector similarity search for Postgres",
            "Store your vectors with the rest of your data.",
            "By default, pgvector performs exact nearest neighbor search, which provides perfect recall.",
            "You can add an index to use approximate nearest neighbor search, which trades some recall for speed. Unlike typical indexes, you will see different results for queries after adding an approximate index.",
            "An HNSW index creates a multilayer graph. It has better query performance than IVFFlat (in terms of speed-recall tradeoff), but has slower build times and uses more memory.",
            "Add an index for each distance function you want to use.",
          ],
          quiz: [
            [
              "What kind of search does pgvector perform by default?",
              "Exact nearest neighbor search with perfect recall",
              [
                "Approximate search with an HNSW index",
                "Keyword search over text columns",
                "Random sampling of rows",
              ],
              "By default, pgvector performs exact nearest neighbor search, which provides perfect recall.",
            ],
            [
              "What does an approximate index trade?",
              "Some recall for speed",
              [
                "Speed for disk space",
                "Accuracy for durability",
                "Memory for security",
              ],
              "You can add an index to use approximate nearest neighbor search, which trades some recall for speed.",
            ],
            [
              "What can change after you add an approximate index?",
              "Queries can return different results",
              [
                "Stored vectors are rounded",
                "Tables become read-only",
                "Distances switch to L1",
              ],
              "Unlike typical indexes, you will see different results for queries after adding an approximate index.",
            ],
            [
              "What structure does an HNSW index create?",
              "A multilayer graph",
              ["A sorted B-tree", "A hash table", "A list of block ranges"],
              "An HNSW index creates a multilayer graph.",
            ],
            [
              "How does HNSW compare with IVFFlat?",
              "Better query performance, but slower builds and more memory",
              [
                "Faster builds and less memory",
                "Exact results with no tradeoff",
                "It only supports L2 distance",
              ],
              "It has better query performance than IVFFlat (in terms of speed-recall tradeoff), but has slower build times and uses more memory.",
            ],
          ],
        },
      ],
    },
  ],
  edges: [
    ["explain-basics", "planner-statistics"],
    ["explain-basics", "index-types"],
    ["planner-statistics", "routine-vacuuming"],
    ["index-types", "vector-search"],
  ],
};

const rust: SeedCourse = {
  slug: "seed-rust-ownership-and-borrowing",
  title: "Rust ownership and borrowing",
  summary:
    "Learn the ownership rules, borrow values through references and slices, and share heap data with Box and Rc.",
  topic: "Rust ownership and borrowing",
  level: "BEGINNER",
  tags: ["rust", "programming", "memory"],
  modules: [
    {
      title: "Ownership and references",
      lessons: [
        {
          key: "ownership-rules",
          title: "The ownership rules",
          summary:
            "Every value has exactly one owner, and Rust drops the value when that owner goes out of scope.",
          objectives: [
            "State the three ownership rules",
            "Explain when Rust calls drop",
          ],
          minutes: 25,
          source: {
            type: "WEB_ARTICLE",
            url: "https://doc.rust-lang.org/book/ch04-01-what-is-ownership.html",
            title: "What Is Ownership? - The Rust Programming Language",
            ...rustBook,
          },
          completeness: "FULL_TEXT",
          excerpt: [
            "Keeping track of what parts of code are using what data on the heap, minimizing the amount of duplicate data on the heap, and cleaning up unused data on the heap so that you don’t run out of space are all problems that ownership addresses.",
            "First, let’s take a look at the ownership rules. Keep these rules in mind as we work through the examples that illustrate them:",
            "Each value in Rust has an owner.\nThere can only be one owner at a time.\nWhen the owner goes out of scope, the value will be dropped.",
            "Rust takes a different path: The memory is automatically returned once the variable that owns it goes out of scope.",
            "When a variable goes out of scope, Rust calls a special function for us. This function is called drop, and it’s where the author of String can put the code to return the memory. Rust calls drop automatically at the closing curly bracket.",
          ],
          quiz: [
            [
              "How many owners can a value have at a time?",
              "Only one owner",
              ["Two owners", "Any number of owners", "No owner"],
              "There can only be one owner at a time.",
            ],
            [
              "What happens to a value when its owner goes out of scope?",
              "The value will be dropped",
              [
                "The value is copied to the stack",
                "The value is moved to a global",
                "The garbage collector marks it",
              ],
              "When the owner goes out of scope, the value will be dropped.",
            ],
            [
              "What is the special function Rust calls when a variable goes out of scope?",
              "drop",
              ["free", "clone", "close"],
              "This function is called drop",
            ],
            [
              "When does Rust call drop automatically?",
              "At the closing curly bracket",
              [
                "When the program exits",
                "When the garbage collector runs",
                "After every assignment",
              ],
              "Rust calls drop automatically at the closing curly bracket.",
            ],
            [
              "Which problems does ownership address?",
              "Tracking heap use, minimizing duplicate heap data and cleaning up unused heap data",
              [
                "Parsing source files faster",
                "Choosing the fastest compiler backend",
                "Formatting code consistently",
              ],
              "Keeping track of what parts of code are using what data on the heap, minimizing the amount of duplicate data on the heap, and cleaning up unused data on the heap so that you don’t run out of space are all problems that ownership addresses.",
            ],
          ],
        },
        {
          key: "references-and-borrowing",
          title: "References and borrowing",
          summary:
            "A reference lets code use a value without owning it, and the mutable reference rule prevents data races at compile time.",
          objectives: [
            "Borrow a value through a reference",
            "Explain the restriction on mutable references",
          ],
          minutes: 25,
          source: {
            type: "WEB_ARTICLE",
            url: "https://doc.rust-lang.org/book/ch04-02-references-and-borrowing.html",
            title: "References and Borrowing - The Rust Programming Language",
            ...rustBook,
          },
          completeness: "FULL_TEXT",
          excerpt: [
            "A reference is like a pointer in that it’s an address we can follow to access the data stored at that address; that data is owned by some other variable. Unlike a pointer, a reference is guaranteed to point to a valid value of a particular type for the life of that reference.",
            "We call the action of creating a reference borrowing. As in real life, if a person owns something, you can borrow it from them. When you’re done, you have to give it back. You don’t own it.",
            "Just as variables are immutable by default, so are references. We’re not allowed to modify something we have a reference to.",
            "Mutable references have one big restriction: If you have a mutable reference to a value, you can have no other references to that value.",
            "The benefit of having this restriction is that Rust can prevent data races at compile time.",
          ],
          quiz: [
            [
              "What is a reference guaranteed to point to?",
              "A valid value of a particular type for the life of the reference",
              [
                "A copy of the value on the heap",
                "A value that the reference owns",
                "Any memory address, valid or not",
              ],
              "Unlike a pointer, a reference is guaranteed to point to a valid value of a particular type for the life of that reference.",
            ],
            [
              "What is the action of creating a reference called?",
              "Borrowing",
              ["Moving", "Cloning", "Dropping"],
              "We call the action of creating a reference borrowing.",
            ],
            [
              "Are references mutable by default?",
              "No, references are immutable by default",
              ["Yes, always", "Only inside loops", "Only for String values"],
              "Just as variables are immutable by default, so are references.",
            ],
            [
              "What is the restriction on mutable references?",
              "While one exists, there can be no other references to that value",
              [
                "They can only point to integers",
                "They must be created inside main",
                "They are copied on every use",
              ],
              "If you have a mutable reference to a value, you can have no other references to that value.",
            ],
            [
              "What does the mutable reference restriction let Rust prevent?",
              "Data races at compile time",
              ["Slow builds", "Integer overflow", "Network timeouts"],
              "The benefit of having this restriction is that Rust can prevent data races at compile time.",
            ],
          ],
        },
        {
          key: "slices",
          title: "The slice type",
          summary:
            "Slices reference part of a collection without owning it, and string slices keep indices tied to their data.",
          objectives: [
            "Create a string slice with a range",
            "Explain why string literals are immutable",
          ],
          minutes: 25,
          source: {
            type: "WEB_ARTICLE",
            url: "https://doc.rust-lang.org/book/ch04-03-slices.html",
            title: "The Slice Type - The Rust Programming Language",
            ...rustBook,
          },
          completeness: "FULL_TEXT",
          excerpt: [
            "Slices let you reference a contiguous sequence of elements in a collection. A slice is a kind of reference, so it does not have ownership.",
            "A string slice is a reference to a contiguous sequence of the elements of a String.",
            "Internally, the slice data structure stores the starting position and the length of the slice, which corresponds to ending_index minus starting_index.",
            "Note: String slice range indices must occur at valid UTF-8 character boundaries. If you attempt to create a string slice in the middle of a multibyte character, your program will exit with an error.",
            "The type of s here is &str: It’s a slice pointing to that specific point of the binary. This is also why string literals are immutable; &str is an immutable reference.",
          ],
          quiz: [
            [
              "Does a slice have ownership of the data it references?",
              "No, a slice is a kind of reference",
              [
                "Yes, it owns a copy",
                "Only for vectors",
                "Only until the next assignment",
              ],
              "A slice is a kind of reference, so it does not have ownership.",
            ],
            [
              "What is a string slice?",
              "A reference to a contiguous sequence of the elements of a String",
              [
                "A new String allocated on the heap",
                "An integer index into a String",
                "A copy of the first word",
              ],
              "A string slice is a reference to a contiguous sequence of the elements of a String.",
            ],
            [
              "What does the slice data structure store internally?",
              "The starting position and the length of the slice",
              [
                "Every element of the slice",
                "Only the ending index",
                "A hash of the contents",
              ],
              "Internally, the slice data structure stores the starting position and the length of the slice",
            ],
            [
              "What happens if you slice a string in the middle of a multibyte character?",
              "The program will exit with an error",
              [
                "The character is replaced silently",
                "The slice becomes empty",
                "The slice grows to the next boundary",
              ],
              "If you attempt to create a string slice in the middle of a multibyte character, your program will exit with an error.",
            ],
            [
              "Why are string literals immutable?",
              "Their type, &str, is an immutable reference",
              [
                "They are stored on the heap",
                "They are always dropped first",
                "They implement the Copy trait",
              ],
              "This is also why string literals are immutable; &str is an immutable reference.",
            ],
          ],
        },
      ],
    },
    {
      title: "Smart pointers",
      lessons: [
        {
          key: "box-pointer",
          title: "Box and the heap",
          summary:
            "A box stores its value on the heap, keeps only a pointer on the stack and makes recursive types possible.",
          objectives: [
            "Store a value on the heap with a box",
            "Explain how boxes enable recursive types",
          ],
          minutes: 20,
          source: {
            type: "WEB_ARTICLE",
            url: "https://doc.rust-lang.org/book/ch15-01-box.html",
            title:
              "Using Box<T> to Point to Data on the Heap - The Rust Programming Language",
            ...rustBook,
          },
          completeness: "FULL_TEXT",
          excerpt: [
            "The most straightforward smart pointer is a box, whose type is written `Box<T>`. Boxes allow you to store data on the heap rather than the stack. What remains on the stack is the pointer to the heap data.",
            "Boxes don’t have performance overhead, other than storing their data on the heap instead of on the stack.",
            "Just like any owned value, when a box goes out of scope, as b does at the end of main, it will be deallocated.",
            "Recursive types pose an issue because Rust needs to know at compile time how much space a type takes up.",
            "Because boxes have a known size, we can enable recursive types by inserting a box in the recursive type definition.",
          ],
          quiz: [
            [
              "Where does a box store its data?",
              "On the heap, with a pointer left on the stack",
              ["On the stack only", "In a global static", "In a file on disk"],
              "Boxes allow you to store data on the heap rather than the stack. What remains on the stack is the pointer to the heap data.",
            ],
            [
              "What performance overhead do boxes have?",
              "None, other than storing their data on the heap",
              [
                "A reference count on every access",
                "A lock on every read",
                "A copy on every move",
              ],
              "Boxes don’t have performance overhead, other than storing their data on the heap instead of on the stack.",
            ],
            [
              "What happens when a box goes out of scope?",
              "It will be deallocated, like any owned value",
              [
                "It leaks until the program ends",
                "It is moved to the caller",
                "It becomes a dangling pointer",
              ],
              "Just like any owned value, when a box goes out of scope, as b does at the end of main, it will be deallocated.",
            ],
            [
              "Why do recursive types pose an issue?",
              "Rust needs to know at compile time how much space a type takes",
              [
                "Recursion is slower than loops",
                "Recursive types cannot be printed",
                "The heap is too small for them",
              ],
              "Recursive types pose an issue because Rust needs to know at compile time how much space a type takes up.",
            ],
            [
              "How do boxes make recursive types possible?",
              "Boxes have a known size",
              [
                "Boxes are reference counted",
                "Boxes disable the borrow checker",
                "Boxes store values on the stack",
              ],
              "Because boxes have a known size, we can enable recursive types by inserting a box in the recursive type definition.",
            ],
          ],
        },
        {
          key: "rc-pointer",
          title: "Shared ownership with Rc",
          summary:
            "Rc counts references so one heap value can have several owners in single-threaded code.",
          objectives: [
            "Explain what reference counting tracks",
            "Decide when Rc is the right tool",
          ],
          minutes: 20,
          source: {
            type: "WEB_ARTICLE",
            url: "https://doc.rust-lang.org/book/ch15-04-rc.html",
            title:
              "Rc<T>, the Reference Counted Smart Pointer - The Rust Programming Language",
            ...rustBook,
          },
          completeness: "FULL_TEXT",
          excerpt: [
            "In the majority of cases, ownership is clear: You know exactly which variable owns a given value. However, there are cases when a single value might have multiple owners.",
            "You have to enable multiple ownership explicitly by using the Rust type `Rc<T>`, which is an abbreviation for reference counting. The `Rc<T>` type keeps track of the number of references to a value to determine whether or not the value is still in use. If there are zero references to a value, the value can be cleaned up without any references becoming invalid.",
            "We use the `Rc<T>` type when we want to allocate some data on the heap for multiple parts of our program to read and we can’t determine at compile time which part will finish using the data last.",
            "Note that `Rc<T>` is only for use in single-threaded scenarios.",
          ],
          quiz: [
            [
              "What is Rc an abbreviation for?",
              "Reference counting",
              ["Read cache", "Runtime check", "Resource container"],
              "which is an abbreviation for reference counting",
            ],
            [
              "What does the Rc type keep track of?",
              "The number of references to a value",
              [
                "The size of the heap",
                "The thread that created the value",
                "The order of assignments",
              ],
              "keeps track of the number of references to a value to determine whether or not the value is still in use",
            ],
            [
              "When can a value behind Rc be cleaned up?",
              "When there are zero references to it",
              [
                "When the first owner goes out of scope",
                "After a fixed timeout",
                "Only when the program exits",
              ],
              "If there are zero references to a value, the value can be cleaned up without any references becoming invalid.",
            ],
            [
              "When is Rc the right choice?",
              "Several parts of a program read heap data and it is unknown which finishes last",
              [
                "One variable clearly owns the value",
                "The value must be mutated from many threads",
                "The value lives only on the stack",
              ],
              "We use the `Rc<T>` type when we want to allocate some data on the heap for multiple parts of our program to read and we can’t determine at compile time which part will finish using the data last.",
            ],
            [
              "In which scenarios can Rc be used?",
              "Single-threaded scenarios only",
              [
                "Multithreaded scenarios only",
                "Any scenario at all",
                "Only in async code",
              ],
              "Note that `Rc<T>` is only for use in single-threaded scenarios.",
            ],
          ],
        },
      ],
    },
  ],
  edges: [
    ["ownership-rules", "references-and-borrowing"],
    ["references-and-borrowing", "slices"],
    ["ownership-rules", "box-pointer"],
    ["box-pointer", "rc-pointer"],
  ],
};

const accessibility: SeedCourse = {
  slug: "seed-web-accessibility",
  title: "Web accessibility",
  summary:
    "Build sites that work for as many people as possible: semantic HTML first, careful CSS and JavaScript, WAI-ARIA where HTML falls short, and accessible media.",
  topic: "Web accessibility",
  level: "BEGINNER",
  tags: ["accessibility", "html", "frontend", "web"],
  modules: [
    {
      title: "Foundations",
      lessons: [
        {
          key: "what-is-accessibility",
          title: "What is accessibility?",
          summary:
            "Accessibility makes sites usable by as many people as possible, and it also helps mobile users and slow connections.",
          objectives: [
            "Define web accessibility",
            "Describe how screen readers are used",
          ],
          minutes: 20,
          source: {
            type: "WEB_ARTICLE",
            url: "https://developer.mozilla.org/en-US/docs/Learn_web_development/Core/Accessibility/What_is_accessibility",
            title: "What is accessibility? - Learn web development | MDN",
            ...mdn,
          },
          completeness: "FULL_TEXT",
          excerpt: [
            "Accessibility is the practice of making your websites usable by as many people as possible. We traditionally think of this as being about people with disabilities, but the practice of making sites accessible also benefits other groups such as those using mobile devices, or those with slow network connections.",
            "Semantic HTML, which improves accessibility, also improves SEO, making your site more findable.",
            "Many people with visual impairments use screen magnifiers that are either physical magnifiers or software zoom capabilities. Most browsers and operating systems these days have zoom capabilities. Some users will rely on screen readers, which is software that reads digital text aloud.",
            "It is a good idea to familiarize yourself with screen readers; you should also set up a screen reader and play around with it, to get an idea of how it works.",
          ],
          quiz: [
            [
              "What is accessibility?",
              "Making websites usable by as many people as possible",
              [
                "Making websites load as fast as possible",
                "Making websites rank first in search",
                "Making websites work offline",
              ],
              "Accessibility is the practice of making your websites usable by as many people as possible.",
            ],
            [
              "Besides people with disabilities, who benefits from accessible sites?",
              "People using mobile devices or slow network connections",
              [
                "Only search engine crawlers",
                "Only site administrators",
                "Nobody else",
              ],
              "the practice of making sites accessible also benefits other groups such as those using mobile devices, or those with slow network connections",
            ],
            [
              "What else does semantic HTML improve?",
              "SEO, making the site more findable",
              [
                "Image compression",
                "Server response time",
                "Database indexing",
              ],
              "Semantic HTML, which improves accessibility, also improves SEO, making your site more findable.",
            ],
            [
              "What is a screen reader?",
              "Software that reads digital text aloud",
              [
                "A physical magnifying glass",
                "A browser extension that blocks ads",
                "A tool that checks color contrast",
              ],
              "Some users will rely on screen readers, which is software that reads digital text aloud.",
            ],
            [
              "What does the article suggest you do with a screen reader?",
              "Set one up and play around with it",
              [
                "Avoid them during development",
                "Only read their documentation",
                "Replace them with captions",
              ],
              "you should also set up a screen reader and play around with it, to get an idea of how it works",
            ],
          ],
        },
        {
          key: "semantic-html",
          title: "HTML: a good basis for accessibility",
          summary:
            "Using the right element for its purpose gives keyboard access and a navigable structure for free.",
          objectives: [
            "Choose semantic elements over generic ones",
            "Explain why text structure helps screen reader users",
          ],
          minutes: 30,
          source: {
            type: "WEB_ARTICLE",
            url: "https://developer.mozilla.org/en-US/docs/Learn_web_development/Core/Accessibility/HTML",
            title:
              "HTML: A good basis for accessibility - Learn web development | MDN",
            ...mdn,
          },
          completeness: "FULL_TEXT",
          excerpt: [
            "As you learn more about HTML — read more resources, look at more examples, etc. — you'll keep seeing a common theme: the importance of using semantic HTML (sometimes called POSH, or Plain Old Semantic HTML). This means using the correct HTML elements for their intended purpose as much as possible.",
            "Not only do HTML `<button>`s have some suitable styling applied by default (which you will probably want to override), they also have built-in keyboard accessibility — users can navigate between buttons using the Tab key and activate their selection using Space, Return or Enter.",
            "Semantic HTML doesn't take any longer to write than non-semantic (bad) markup if you do it consistently from the start of your project.",
            "One of the best accessibility aids a screen reader user can have is an excellent text structure with headings, paragraphs, lists, etc.",
          ],
          quiz: [
            [
              "What does POSH stand for?",
              "Plain Old Semantic HTML",
              [
                "Portable Open Styled HTML",
                "Page Object Styling Helper",
                "Progressive Offline Semantic Hosting",
              ],
              "sometimes called POSH, or Plain Old Semantic HTML",
            ],
            [
              "What does using semantic HTML mean?",
              "Using the correct HTML elements for their intended purpose",
              [
                "Writing all markup in div elements",
                "Styling every element with CSS",
                "Generating HTML with JavaScript only",
              ],
              "This means using the correct HTML elements for their intended purpose as much as possible.",
            ],
            [
              "How do users reach and activate HTML buttons with a keyboard?",
              "Tab to navigate, and Space, Return or Enter to activate",
              [
                "Arrow keys only",
                "Buttons cannot be used with a keyboard",
                "Escape to activate",
              ],
              "users can navigate between buttons using the Tab key and activate their selection using Space, Return or Enter",
            ],
            [
              "Does semantic HTML take longer to write?",
              "No, not if you do it consistently from the start",
              [
                "Yes, about twice as long",
                "Only for forms",
                "Only in large projects",
              ],
              "Semantic HTML doesn't take any longer to write than non-semantic (bad) markup if you do it consistently from the start of your project.",
            ],
            [
              "What is one of the best aids for a screen reader user?",
              "An excellent text structure with headings, paragraphs and lists",
              [
                "Animated page transitions",
                "Large background images",
                "Text set inside images",
              ],
              "One of the best accessibility aids a screen reader user can have is an excellent text structure with headings, paragraphs, lists, etc.",
            ],
          ],
        },
        {
          key: "css-and-javascript",
          title: "CSS and JavaScript accessibility",
          summary:
            "Styling and scripts can help or hurt accessibility; keep elements looking and behaving as users expect.",
          objectives: [
            "Style headings without hiding their purpose",
            "Check text color contrast",
          ],
          minutes: 30,
          source: {
            type: "WEB_ARTICLE",
            url: "https://developer.mozilla.org/en-US/docs/Learn_web_development/Core/Accessibility/CSS_and_JavaScript",
            title:
              "CSS and JavaScript accessibility best practices - Learn web development | MDN",
            ...mdn,
          },
          completeness: "FULL_TEXT",
          excerpt: [
            "CSS and JavaScript don't have the same immediate importance for accessibility as HTML, but they are still able to help or damage accessibility, depending on how they are used.",
            "It is possible to use CSS to make any HTML element look like anything, but this doesn't mean that you should.",
            "As an example, a screen reader user can't navigate a page via heading elements if the developer hasn't appropriately used heading elements to markup the content. By the same token, a heading loses its visual purpose if you style it so it doesn't look like a heading.",
            "Your text color should contrast well with your background color.",
            "The recognized styling convention for abbreviations is a dotted underline, and it is unwise to significantly deviate from this.",
          ],
          quiz: [
            [
              "How do CSS and JavaScript affect accessibility?",
              "They can help or damage it, depending on how they are used",
              [
                "They have no effect at all",
                "They always improve it",
                "They only affect performance",
              ],
              "they are still able to help or damage accessibility, depending on how they are used",
            ],
            [
              "Should you use CSS to make any element look like anything?",
              "It is possible, but that doesn't mean you should",
              [
                "Yes, that is best practice",
                "No, CSS cannot change elements",
                "Only for buttons",
              ],
              "It is possible to use CSS to make any HTML element look like anything, but this doesn't mean that you should.",
            ],
            [
              "When can't a screen reader user navigate a page by headings?",
              "When the developer hasn't marked up the content with heading elements",
              [
                "When the page uses a dark theme",
                "When headings are bold",
                "When the page has more than three headings",
              ],
              "a screen reader user can't navigate a page via heading elements if the developer hasn't appropriately used heading elements to markup the content",
            ],
            [
              "What should your text color do?",
              "Contrast well with the background color",
              [
                "Match the background color",
                "Change on every page",
                "Always be red",
              ],
              "Your text color should contrast well with your background color.",
            ],
            [
              "What is the recognized styling convention for abbreviations?",
              "A dotted underline",
              ["Bold italic text", "A red background", "All capital letters"],
              "The recognized styling convention for abbreviations is a dotted underline",
            ],
          ],
        },
      ],
    },
    {
      title: "Rich content",
      lessons: [
        {
          key: "wai-aria",
          title: "WAI-ARIA basics",
          summary:
            "ARIA roles, properties and states add semantics that HTML lacks, and they only change what assistive technology is told.",
          objectives: [
            "Name the three main features of WAI-ARIA",
            "Contrast ARIA states with properties",
          ],
          minutes: 35,
          source: {
            type: "WEB_ARTICLE",
            url: "https://developer.mozilla.org/en-US/docs/Learn_web_development/Core/Accessibility/WAI-ARIA_basics",
            title: "WAI-ARIA basics - Learn web development | MDN",
            ...mdn,
          },
          completeness: "FULL_TEXT",
          excerpt: [
            "WAI-ARIA (Web Accessibility Initiative - Accessible Rich Internet Applications) is a specification written by the W3C, defining a set of additional HTML attributes that can be applied to elements to provide additional semantics and improve accessibility wherever it is lacking. There are three main features defined in the spec:",
            "Roles\n\nThese define what an element is or does.",
            "Properties\n\nThese define properties of elements, which can be used to give them extra meaning or semantics.",
            'States\n\nSpecial properties that define the current conditions of elements, such as `aria-disabled="true"`, which specifies to a screen reader that a form input is currently disabled. States differ from properties in that properties don\'t change throughout the lifecycle of an app, whereas states can change, generally programmatically via JavaScript.',
            "An important point about WAI-ARIA attributes is that they don't affect anything about the web page, except for the information exposed by the browser's accessibility APIs (where screen readers get their information from).",
          ],
          quiz: [
            [
              "Who wrote the WAI-ARIA specification?",
              "The W3C",
              ["Mozilla", "The WHATWG browser vendors", "The ECMA committee"],
              "is a specification written by the W3C",
            ],
            [
              "What do ARIA roles define?",
              "What an element is or does",
              [
                "How an element is styled",
                "When an element loads",
                "Which server renders the element",
              ],
              "These define what an element is or does.",
            ],
            [
              "How do ARIA states differ from properties?",
              "States can change during the app's lifecycle; properties don't",
              [
                "Properties change and states never do",
                "States are only for images",
                "There is no difference",
              ],
              "States differ from properties in that properties don't change throughout the lifecycle of an app, whereas states can change, generally programmatically via JavaScript.",
            ],
            [
              'What does aria-disabled="true" tell a screen reader?',
              "That a form input is currently disabled",
              [
                "That a page is loading",
                "That an image is decorative",
                "That a link opens a new tab",
              ],
              "which specifies to a screen reader that a form input is currently disabled",
            ],
            [
              "What do WAI-ARIA attributes change about a page?",
              "Only the information exposed by the browser's accessibility APIs",
              [
                "The page layout and colors",
                "The page's network requests",
                "How fast scripts run",
              ],
              "they don't affect anything about the web page, except for the information exposed by the browser's accessibility APIs",
            ],
          ],
        },
        {
          key: "accessible-multimedia",
          title: "Accessible multimedia",
          summary:
            "Images need text alternatives, and native media controls often need accessible custom replacements.",
          objectives: [
            "Provide text alternatives for visual content",
            "Explain the problems with native media controls",
          ],
          minutes: 30,
          source: {
            type: "WEB_ARTICLE",
            url: "https://developer.mozilla.org/en-US/docs/Learn_web_development/Core/Accessibility/Multimedia",
            title: "Accessible multimedia - Learn web development | MDN",
            ...mdn,
          },
          completeness: "FULL_TEXT",
          excerpt: [
            "Images, audio tracks, videos, `<canvas>` elements, etc., aren't as easily understood by screen readers or navigated by the keyboard, and we need to give them a helping hand.",
            "In short, you should ensure that where possible visual content has an alternative text available for screen readers to pick up and read to their users.",
            "HTML video and audio instances even come with a set of inbuilt controls that allow you to control the media straight out of the box.",
            "However, there are problems with these controls:\n\nThey are not keyboard-accessible in most browsers, i.e., you can't tab between the controls inside the native player. Opera and Chrome provide this to some degree, but it still isn't ideal.\n\nDifferent browsers give the native controls differing styling and functionality, and they aren't stylable, meaning that they can't be easily made to follow a site style guide.",
            "HTML video and audio share an API — HTML Media Element — which allows you to map custom functionality to buttons and other controls — both of which you define yourself.",
          ],
          quiz: [
            [
              "Why does multimedia need extra care?",
              "It isn't as easily understood by screen readers or navigated by keyboard",
              [
                "It always loads too slowly",
                "Browsers refuse to display it",
                "It cannot be styled at all",
              ],
              "aren't as easily understood by screen readers or navigated by the keyboard",
            ],
            [
              "What should visual content have where possible?",
              "An alternative text for screen readers",
              [
                "A higher resolution",
                "An animated border",
                "A download button",
              ],
              "you should ensure that where possible visual content has an alternative text available for screen readers to pick up and read to their users",
            ],
            [
              "What is the keyboard problem with native media controls?",
              "They are not keyboard-accessible in most browsers",
              [
                "They only work with a mouse wheel",
                "They require a touch screen",
                "They disable the Tab key on the page",
              ],
              "They are not keyboard-accessible in most browsers",
            ],
            [
              "What is the styling problem with native media controls?",
              "They differ between browsers and aren't stylable",
              [
                "They are always invisible",
                "They are identical everywhere",
                "They can only be styled with JavaScript",
              ],
              "Different browsers give the native controls differing styling and functionality, and they aren't stylable",
            ],
            [
              "Which API lets you build custom media controls?",
              "HTML Media Element",
              ["Web Storage", "Fetch", "Geolocation"],
              "HTML video and audio share an API — HTML Media Element — which allows you to map custom functionality to buttons and other controls",
            ],
          ],
        },
      ],
    },
  ],
  edges: [
    ["what-is-accessibility", "semantic-html"],
    ["semantic-html", "css-and-javascript"],
    ["semantic-html", "wai-aria"],
    ["wai-aria", "accessible-multimedia"],
  ],
};

const machineLearning: SeedCourse = {
  slug: "seed-machine-learning-foundations",
  title: "Machine learning foundations",
  summary:
    "Start with scikit-learn and linear models, evaluate them honestly with held-out data and cross-validation, then see how neural networks learn.",
  topic: "Machine learning foundations",
  level: "BEGINNER",
  tags: ["machine-learning", "python", "data-science"],
  modules: [
    {
      title: "Classical models",
      lessons: [
        {
          key: "scikit-learn",
          title: "Getting started with scikit-learn",
          summary:
            "scikit-learn is a BSD-licensed Python library for machine learning built on SciPy.",
          objectives: [
            "Describe what scikit-learn is built on",
            "Install scikit-learn",
          ],
          minutes: 10,
          source: {
            type: "GITHUB_README",
            url: "https://github.com/scikit-learn/scikit-learn",
            externalId: "scikit-learn/scikit-learn",
            title: "scikit-learn: machine learning in Python",
            author: "scikit-learn",
            license: "BSD-3-Clause",
          },
          completeness: "FULL_TEXT",
          excerpt: [
            "**scikit-learn** is a Python module for machine learning built on top of SciPy and is distributed under the 3-Clause BSD license.",
            "The project was started in 2007 by David Cournapeau as a Google Summer of Code project, and since then many volunteers have contributed.",
            "If you already have a working installation of NumPy and SciPy, the easiest way to install scikit-learn is using `pip`.",
            "We welcome new contributors of all experience levels. The scikit-learn community goals are to be helpful, welcoming, and effective.",
          ],
          quiz: [
            [
              "What is scikit-learn built on top of?",
              "SciPy",
              ["TensorFlow", "Apache Spark", "R"],
              "is a Python module for machine learning built on top of SciPy",
            ],
            [
              "Under which license is scikit-learn distributed?",
              "The 3-Clause BSD license",
              [
                "GPL-3.0",
                "A proprietary license",
                "Creative Commons NonCommercial",
              ],
              "is distributed under the 3-Clause BSD license",
            ],
            [
              "Who started the project, and when?",
              "David Cournapeau, in 2007, as a Google Summer of Code project",
              [
                "A university lab in 2015",
                "A cloud vendor in 2012",
                "The Python core team in 2000",
              ],
              "The project was started in 2007 by David Cournapeau as a Google Summer of Code project",
            ],
            [
              "What is the easiest way to install scikit-learn with NumPy and SciPy already present?",
              "Using pip",
              [
                "Compiling from source",
                "Using a Docker image",
                "Copying files manually",
              ],
              "the easiest way to install scikit-learn is using `pip`",
            ],
            [
              "What are the community's goals?",
              "To be helpful, welcoming, and effective",
              [
                "To be fast, small, and closed",
                "To ship one release a year",
                "To support only experts",
              ],
              "The scikit-learn community goals are to be helpful, welcoming, and effective.",
            ],
          ],
        },
        {
          key: "linear-models",
          title: "Linear models",
          summary:
            "Linear models predict a target as a linear combination of features; ridge regression penalizes large coefficients.",
          objectives: [
            "Explain what ordinary least squares relies on",
            "Describe what ridge regression adds",
          ],
          minutes: 30,
          source: {
            type: "WEB_ARTICLE",
            url: "https://scikit-learn.org/stable/modules/linear_model.html",
            title: "1.1. Linear Models",
            ...sklearnDocs,
          },
          completeness: "FULL_TEXT",
          excerpt: [
            "The following are a set of methods intended for regression in which the target value is expected to be a linear combination of the features.",
            "The coefficient estimates for Ordinary Least Squares rely on the independence of the features.",
            "This situation of multicollinearity can arise, for example, when data are collected without an experimental design.",
            "It is possible to constrain all the coefficients to be non-negative, which may be useful when they represent some physical or naturally non-negative quantities (e.g., frequency counts or prices of goods).",
            "Ridge regression addresses some of the problems of Ordinary Least Squares by imposing a penalty on the size of the coefficients.",
          ],
          quiz: [
            [
              "In linear models, what is the target value expected to be?",
              "A linear combination of the features",
              [
                "The largest feature value",
                "A random sample of the features",
                "The product of all features",
              ],
              "the target value is expected to be a linear combination of the features",
            ],
            [
              "What do Ordinary Least Squares estimates rely on?",
              "The independence of the features",
              [
                "A very large learning rate",
                "Categorical targets",
                "Features with missing values",
              ],
              "The coefficient estimates for Ordinary Least Squares rely on the independence of the features.",
            ],
            [
              "When can multicollinearity arise?",
              "When data are collected without an experimental design",
              [
                "When the dataset has exactly one feature",
                "When coefficients are non-negative",
                "When the model is trained twice",
              ],
              "This situation of multicollinearity can arise, for example, when data are collected without an experimental design.",
            ],
            [
              "When is constraining coefficients to be non-negative useful?",
              "When they represent naturally non-negative quantities such as prices",
              [
                "When features are text",
                "When the dataset is very small",
                "When targets are negative",
              ],
              "which may be useful when they represent some physical or naturally non-negative quantities",
            ],
            [
              "How does ridge regression address problems of Ordinary Least Squares?",
              "It imposes a penalty on the size of the coefficients",
              [
                "It removes the intercept",
                "It doubles the training data",
                "It ignores correlated features",
              ],
              "Ridge regression addresses some of the problems of Ordinary Least Squares by imposing a penalty on the size of the coefficients.",
            ],
          ],
        },
        {
          key: "cross-validation",
          title: "Cross-validation",
          summary:
            "Testing on training data hides overfitting; hold out a test set and use k-fold cross-validation for tuning.",
          objectives: [
            "Explain why models are evaluated on held-out data",
            "Describe k-fold cross-validation",
          ],
          minutes: 35,
          source: {
            type: "WEB_ARTICLE",
            url: "https://scikit-learn.org/stable/modules/cross_validation.html",
            title: "3.1. Cross-validation: evaluating estimator performance",
            ...sklearnDocs,
          },
          completeness: "FULL_TEXT",
          excerpt: [
            "Learning the parameters of a prediction function and testing it on the same data is a methodological mistake: a model that would just repeat the labels of the samples that it has just seen would have a perfect score but would fail to predict anything useful on yet-unseen data. This situation is called overfitting. To avoid it, it is common practice when performing a (supervised) machine learning experiment to hold out part of the available data as a test set X_test, y_test.",
            "In scikit-learn a random split into training and test sets can be quickly computed with the train_test_split helper function.",
            "A solution to this problem is a procedure called cross-validation (CV for short). A test set should still be held out for final evaluation, but the validation set is no longer needed when doing CV. In the basic approach, called k-fold CV, the training set is split into k smaller sets",
          ],
          quiz: [
            [
              "What is wrong with testing a model on the data it learned from?",
              "It is a methodological mistake that hides poor predictions on unseen data",
              [
                "It makes training slower",
                "It uses too much memory",
                "Nothing; it is best practice",
              ],
              "Learning the parameters of a prediction function and testing it on the same data is a methodological mistake",
            ],
            [
              "What is a model that scores perfectly on seen data but fails on unseen data said to do?",
              "Overfitting",
              ["Underfitting", "Converging", "Regularizing"],
              "This situation is called overfitting.",
            ],
            [
              "What is common practice to avoid overfitting in an experiment?",
              "Hold out part of the available data as a test set",
              [
                "Train on all data twice",
                "Remove the labels",
                "Add more features",
              ],
              "it is common practice when performing a (supervised) machine learning experiment to hold out part of the available data as a test set",
            ],
            [
              "Which scikit-learn helper computes a random train and test split?",
              "train_test_split",
              ["cross_val_score", "GridSearchCV", "StandardScaler"],
              "a random split into training and test sets can be quickly computed with the train_test_split helper function",
            ],
            [
              "In k-fold cross-validation, how is the training set divided?",
              "Into k smaller sets",
              [
                "Into two equal halves",
                "Into one set per feature",
                "It is not divided",
              ],
              "In the basic approach, called k-fold CV, the training set is split into k smaller sets",
            ],
          ],
        },
      ],
    },
    {
      title: "Neural networks",
      lessons: [
        {
          key: "neural-networks",
          title: "What is a neural network?",
          summary:
            "A visual introduction to the structure of a neural network.",
          objectives: ["Describe the layers of a simple neural network"],
          minutes: 19,
          source: {
            type: "YOUTUBE_VIDEO",
            url: "https://www.youtube.com/watch?v=aircAruvnKk",
            externalId: "aircAruvnKk",
            title: "But what is a neural network? | Deep learning chapter 1",
            author: "3Blue1Brown",
            license: null,
          },
          completeness: "METADATA_ONLY",
          excerpt: ["But what is a neural network? | Deep learning chapter 1"],
        },
        {
          key: "gradient-descent",
          title: "Gradient descent",
          summary:
            "A visual explanation of how neural networks learn by gradient descent.",
          objectives: ["Explain how gradient descent lowers a cost function"],
          minutes: 21,
          source: {
            type: "YOUTUBE_VIDEO",
            url: "https://www.youtube.com/watch?v=IHZwWFHWa-w",
            externalId: "IHZwWFHWa-w",
            title:
              "Gradient descent, how neural networks learn | Deep Learning Chapter 2",
            author: "3Blue1Brown",
            license: null,
          },
          completeness: "METADATA_ONLY",
          excerpt: [
            "Gradient descent, how neural networks learn | Deep Learning Chapter 2",
          ],
        },
      ],
    },
  ],
  edges: [
    ["scikit-learn", "linear-models"],
    ["linear-models", "cross-validation"],
    ["linear-models", "gradient-descent"],
    ["neural-networks", "gradient-descent"],
  ],
};

/** Ordered newest first: the first course gets the most recent publication time. */
export const seedCourses: readonly SeedCourse[] = [
  postgres,
  rust,
  accessibility,
  machineLearning,
];
