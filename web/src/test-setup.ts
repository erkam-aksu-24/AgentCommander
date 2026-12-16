// Tests assert the Turkish source texts, so pin the UI language regardless of the machine's locale
// (Node 21+ has a global navigator whose language follows the OS, e.g. "en-US" on CI runners).
Object.defineProperty(globalThis.navigator, "language", { value: "tr-TR", configurable: true });
