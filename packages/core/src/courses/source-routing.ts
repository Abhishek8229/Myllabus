// Stack Exchange API site parameters. Order specific disciplines before broad ones.
const stackSites = [
  [
    "dba",
    /\b(sql|postgres(?:ql)?|mysql|sqlite|databases?|query (?:planning|engines|optimization)|columnar formats?|storage engines?)\b/i,
  ],
  [
    "bioinformatics",
    /\b(bioinformatics|computational biology|genome assembly)\b/i,
  ],
  [
    "astronomy",
    /\b(astronomy|astrophysics|cosmology|exoplanets?|telescopes?)\b/i,
  ],
  [
    "physics",
    /\b(physics|quantum|thermodynamics|relativity|electromagnetism|optics)\b/i,
  ],
  [
    "chemistry",
    /\b(chemistry|chemical (?:bonds?|reactions?)|stoichiometry|electrochemistry)\b/i,
  ],
  [
    "biology",
    /\b(biology|genetics|botany|zoology|ecology|microbiology|evolution|photosynthesis)\b/i,
  ],
  [
    "earthscience",
    /\b(geology|geography|earth science|climate|volcan(?:o|oes|ology)|meteorology|oceanography)\b/i,
  ],
  [
    "stats",
    /\b(statistics|statistical|probability|regression|bayesian|hypothesis testing)\b/i,
  ],
  [
    "math",
    /\b(math(?:ematics)?|algebra|calculus|geometry|trigonometry|number theory|differential equations)\b/i,
  ],
  [
    "electronics",
    /\b(electronics|electrical engineering|circuits?|microcontrollers?|arduino|semiconductors?)\b/i,
  ],
  [
    "engineering",
    /\b(engineering|robotics|control systems|signal processing|computer architecture)\b/i,
  ],
  [
    "security",
    /\b(cybersecurity|network security|penetration testing|digital certificates|cryptographic certificates)\b/i,
  ],
  ["crypto", /\b(cryptography|cryptographic|encryption)\b/i],
  ["unix", /\b(linux|unix|bash|shell scripting)\b/i],
  [
    "datascience",
    /\b(data science|machine learning|deep learning|neural networks?|computer vision|artificial intelligence|llms?)\b/i,
  ],
  [
    "cs",
    /\b(computer science|algorithms?|automata|computability|complexity theory|data structures)\b/i,
  ],
  [
    "history",
    /\b(history|historical|renaissance|ancient (?:rome|greece|egypt)|world war|medieval)\b/i,
  ],
  [
    "economics",
    /\b(economics|macroeconomic|microeconomic|inflation|monetary policy|game theory)\b/i,
  ],
  [
    "philosophy",
    /\b(philosophy|epistemology|metaphysics|ethics|formal logic)\b/i,
  ],
  ["psychology", /\b(psychology|cognitive science|neuroscience)\b/i],
  ["linguistics", /\b(linguistics|phonetics|phonology|syntax|morphology)\b/i],
  ["music", /\b(music|piano|guitar|songwriting|orchestration)\b/i],
  ["cooking", /\b(cooking|baking|culinary|sourdough|cookery|recipes?)\b/i],
  ["graphicdesign", /\b(graphic design|typography|illustrator|photoshop)\b/i],
  ["photo", /\b(photography|photographic|camera lenses)\b/i],
  ["literature", /\b(literature|literary criticism|poetry)\b/i],
  ["travel", /\b(travel|tourism|backpacking)\b/i],
  ["fitness", /\b(physical fitness|strength training|weightlifting)\b/i],
  [
    "writing",
    /\b(creative writing|screenwriting|fiction writing|storytelling)\b/i,
  ],
] as const;

const software =
  /\b(software|programming|coding|web development|app development|apis?|node\.?js|react|vue|svelte|javascript|typescript|python|rust|java|kotlin|swift|golang|ruby|php|html|css|linux|docker|kubernetes|devops|aws|azure|compilers?|distributed systems|message queues?|storage systems|resilient storage|data engineering)\b|\bc(?:\+\+|#)(?!\w)/i;
const engineeringSites = new Set([
  "dba",
  "bioinformatics",
  "electronics",
  "engineering",
  "security",
  "crypto",
  "unix",
  "datascience",
  "cs",
]);
const arxivSites = new Set([
  "astronomy",
  "physics",
  "biology",
  "bioinformatics",
  "earthscience",
  "stats",
  "math",
  "electronics",
  "engineering",
  "security",
  "crypto",
  "datascience",
  "cs",
  "economics",
]);
const devTags = [
  ["postgres", /\bpostgres(?:ql)?\b/i],
  [
    "sql",
    /\b(sql|databases?|query planning|query engines|columnar formats?)\b/i,
  ],
  ["webdev", /\b(web development|html|css)\b/i],
  ["javascript", /\b(javascript|node\.?js)\b/i],
  ["typescript", /\btypescript\b/i],
  ["react", /\breact\b/i],
  ["python", /\bpython\b/i],
  ["rust", /\brust\b/i],
  ["java", /\bjava\b/i],
  ["go", /\bgolang\b/i],
  ["cpp", /\bc\+\+/i],
  ["csharp", /\bc#/i],
  ["electronics", /\b(electronics|circuits?|microcontrollers?|arduino)\b/i],
  ["robotics", /\brobotics\b/i],
  [
    "devops",
    /\b(devops|linux|docker|kubernetes|aws|azure|distributed systems)\b/i,
  ],
  [
    "machinelearning",
    /\b(machine learning|neural networks?|data science|deep learning)\b/i,
  ],
  ["security", /\b(security|cryptography|cryptographic|encryption)\b/i],
] as const;

export function routeSources(
  topic: string,
  module: { title: string; query: string },
) {
  const subject = [module.title, module.query].join(" ");
  const site = [subject, topic]
    .map((text) => stackSites.find(([, pattern]) => pattern.test(text))?.[0])
    .find((value) => value !== undefined);
  // A matched nontechnical discipline takes precedence over ambiguous language
  // names such as Java in history or Python in biology.
  const technical = site
    ? engineeringSites.has(site)
    : software.test(subject + " " + topic);
  return {
    github: technical,
    devTag: technical
      ? (devTags.find(([, pattern]) =>
          pattern.test(subject + " " + topic),
        )?.[0] ?? "programming")
      : undefined,
    stackSite: site ?? (technical ? "stackoverflow" : undefined),
    arxiv: technical || (site !== undefined && arxivSites.has(site)),
  };
}
