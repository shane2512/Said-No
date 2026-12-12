// Every number below comes from docs/spike-results.md or the test suite. Examples are labelled as demo data.
export const TESTS = "77";

export const NAV = [
  { href: "#how", label: "How it works", id: "how" },
  { href: "#proof", label: "Proof", id: "proof" },
  { href: "#stack", label: "Stack", id: "stack" },
  { href: "#words", label: "In your words", id: "words" },
  { href: "#keeps", label: "Memory", id: "keeps" },
  { href: "#faq", label: "FAQ", id: "faq" },
  { href: "/docs", label: "Docs" },
  { href: "#log", label: "Build log", id: "log" },
];

export const LOGOS: Record<string, string> = { Morse: "/logos/morse.svg", Arc: "/logos/arc.jpg", Walrus: "/logos/walrus.svg" };
export const BUILT_ON = ["Arc", "Morse", "Walrus"];

export const SCOPE = ["Transfers", "New recipients", "Large amounts", "Late-night sends"];

export const LADDER = [
  { n: "01", title: "Normal: no relevant memory", icon: "normal" },
  { n: "02", title: "Reminder: one similar denial", icon: "reminder" },
  { n: "03", title: "Reflection: asks you to reconsider", icon: "reflection" },
  { n: "04", title: "Hold: confirm it is intentional", icon: "hold" },
  { n: "05", title: "Counterfactual: the verdict without memory", icon: "counter" },
  { n: "06", title: "Regret replay: your original reason", icon: "replay" },
];

export const PROOF = [
  {
    tag: "Arc RPC",
    name: "Live chain facts",
    stats: [
      ["5042002", "Arc chain ID"],
      ["6", "USDC decimals"],
      ["ERC-20", "Transfer interface"],
      ["Testnet", "Current network"],
    ],
  },
  {
    tag: "Morse / Walrus",
    name: "Decisions remembered",
    stats: [
      ["SDK", "Server adapter"],
      ["Blob", "Walrus content"],
      ["Entry", "Morse receipt"],
      ["Testnet", "May reset"],
    ],
  },
  {
    tag: "Engine",
    name: "Explainable verdicts",
    stats: [
      [TESTS, "Tests passing"],
      ["4", "Friction levels"],
      ["4", "Fixed weights"],
      ["0", "ML claims"],
    ],
  },
  {
    tag: "Fail closed",
    name: "Never a silent allow",
    stats: [
      ["2", "Retries on 429"],
      ["Reflect", "If data is missing"],
      ["Off", "Public execute"],
      ["1", "Write per decision"],
    ],
  },
  {
    tag: "Networks",
    name: "Current integration",
    stats: [
      ["Arc", "USDC payment chain"],
      ["Morse", "Decision receipts"],
      ["Walrus", "Memory storage"],
      ["EVM", "Browser wallet"],
    ],
  },
];

export const STACK = [
  { name: "Morse", href: "https://docs.morsecms.xyz/quick-start-sdk.html", text: "Publishes refused-transfer decision JSON to Walrus and retrieves it through the Morse SDK." },
  { name: "Walrus", href: "https://docs.wal.app/", text: "Stores Morse decision blobs. Testnet data can reset, so receipts and entry IDs are not permanent." },
  { name: "Arc", href: "https://docs.arc.network/arc/references/contract-addresses", text: "USDC transfer chain. The browser wallet signs and broadcasts ERC-20 transfer(address,uint256) transactions." },
  { name: "viem", href: "https://viem.sh/", text: "Typed RPC reads, exact USDC parsing, chain validation, transfer simulation, signing and receipt polling." },
];

// Demo data only: these illustrate the product and are not real users or endorsements.
export const WORDS = [
  { who: "0x8a…21f", sub: "Denied 7 USDC, new recipient", quote: "Too large for someone I have never paid. If this is real they can send a small test first." },
  { who: "0x41…c07", sub: "Denied 12 USDC, 02:14", quote: "Random address from Discord, felt scammy. I do not make decisions like this at 2am." },
  { who: "0xd3…9ea", sub: "Denied 5 USDC, first interaction", quote: "I was rushed into this. Nobody who means well needs an answer in five minutes." },
  { who: "0x7c…b18", sub: "Overrode warning, 1 USDC", quote: "I know this one. It is my own second wallet, so stop asking me about it." },
  { who: "0x2f…e64", sub: "Denied 20 USDC, unusual size", quote: "Ten times what I normally send. Make me look at this twice." },
];

export const KEEPS = [
  { name: "Hard memory", sub: "Never send to this", tile: "star", why: "A permanent rule for one address. It always holds until you delete it." },
  { name: "Soft memory", sub: "Careful at this size", tile: "spheres", why: "A preference about amounts. It raises friction on similar sends without blocking." },
  { name: "Context memory", sub: "Why you said no", tile: "ball", why: "The late hour, the new recipient, your own words. Quoted back when it matches." },
  { name: "Counter-evidence", sub: "Approvals count too", tile: "star2", why: "Approvals and overrides offset denials, so it never hardens into a blacklist." },
];

export const FAQ = [
  ["What does Said-No do?", "Before an Arc Testnet USDC transfer, it reads Arc facts and recalls your past decisions through Morse/Walrus. If you rejected something similar, it raises the friction and quotes your own reason."],
  ["Does it decide what is dangerous?", "No. It does not claim a transaction is objectively unsafe. It asks whether you still agree with a decision you already made, and you stay in control."],
  ["Is this machine learning?", "No. It is explainable similarity-weighted memory: fixed, printed weights for recipient, amount, time of day and interaction pattern, compared against your stored decisions."],
  ["Why Morse/Walrus instead of only a database?", "Morse publishes decision JSON as immutable Walrus content and exposes entry/blob receipts. Per-wallet application namespaces prevent one wallet from reading another wallet's memories."],
  ["What does Arc do here?", "Arc Testnet is the payment chain. viem reads the USDC contract and the connected browser wallet signs and broadcasts the ERC-20 transfer. Arc uses USDC for native gas, but USDC ERC-20 amounts use 6 decimals."],
  ["What happens if Arc or Morse is unavailable?", "The app fails closed. Missing chain facts or memory raises the verdict to at least Reflection, and failed signing or simulation never silently becomes approval."],
  ["A denied transfer has no Arc transaction. What is the proof?", "The refusal is written through Morse to Walrus. The Morse entry ID and Walrus blob/read URL are the receipt, together with the wallet address and request ID."],
];

export const LOG = [
  { title: "Arc Testnet configured as chain 5042002", tag: "Port", date: "December 11, 2026", icon: "star" },
  { title: "Morse SDK server adapter added for Walrus decisions", tag: "Port", date: "December 11, 2026", icon: "ball" },
  { title: "USDC uses exact 6-decimal integer arithmetic", tag: "Adapter", date: "December 11, 2026", icon: "spheres" },
];
