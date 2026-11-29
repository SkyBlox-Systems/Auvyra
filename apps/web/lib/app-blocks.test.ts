import { describe, expect, it } from "vitest";
import { articleBlocks } from "./app-blocks";

describe("a story for the app", () => {
  it("turns the editor's HTML into blocks, with formatting as plain text", () => {
    const html = [
      "<h2>On the <em>north</em> pier</h2>",
      "<p>Our new <strong>transmitter</strong> went live &amp; it&#39;s <a href=\"https://example.com\">loud</a>.<br>Thanks, all.</p>",
      "<ul><li><p>Clearer up the coast</p></li><li>Fewer drop-outs</li></ul>",
      "<ol><li>Tune in</li></ol>",
      "<blockquote><p>Best night of radio yet.</p></blockquote>",
      "<hr>",
      '<img src="/uploads/pier.jpg" alt="The pier at night">',
      "<pre><code>88.1 FM</code></pre>",
      "<p></p>",
    ].join("");
    expect(articleBlocks(html, (url) => new URL(url, "https://radio.example.com").href)).toEqual([
      { type: "heading", text: "On the north pier" },
      { type: "paragraph", text: "Our new transmitter went live & it's loud.\nThanks, all." },
      { type: "list", ordered: false, items: ["Clearer up the coast", "Fewer drop-outs"] },
      { type: "list", ordered: true, items: ["Tune in"] },
      { type: "quote", text: "Best night of radio yet." },
      { type: "rule" },
      { type: "image", url: "https://radio.example.com/uploads/pier.jpg", alt: "The pier at night" },
      { type: "code", text: "88.1 FM" },
    ]);
  });

  it("puts a picture inside a paragraph after its words, and drops anything unsafe", () => {
    const html = '<p>Before <img src="https://cdn.example.com/a.png" alt="A"> after</p><script>alert(1)</script><p onclick="x()">Safe</p><img src="javascript:alert(1)">';
    expect(articleBlocks(html)).toEqual([
      { type: "paragraph", text: "Before after" },
      { type: "image", url: "https://cdn.example.com/a.png", alt: "A" },
      { type: "paragraph", text: "Safe" },
    ]);
  });
});
