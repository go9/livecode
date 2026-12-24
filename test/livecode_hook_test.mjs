import assert from "node:assert/strict"
import { readFile } from "node:fs/promises"
import test from "node:test"

const source = await readFile(new URL("../priv/static/livecode/livecode.js", import.meta.url), "utf8")
const moduleUrl = `data:text/javascript;base64,${Buffer.from(`${source}\nexport { renderLineNumbers, markdownLine, markdownEnter, changedLines, drawLine }`).toString("base64")}`
const { renderLineNumbers, markdownLine, markdownEnter, changedLines, drawLine } = await import(moduleUrl)

test("line numbers follow the textarea's logical lines", () => {
  const gutter = { childElementCount: 0, innerHTML: "" }

  renderLineNumbers(gutter, "")
  assert.equal(gutter.innerHTML, "<span>1</span>")

  gutter.childElementCount = 1
  renderLineNumbers(gutter, "first\nsecond\n")
  assert.equal(gutter.innerHTML, "<span>1</span><span>2</span><span>3</span>")

  gutter.childElementCount = 3
  renderLineNumbers(gutter, "only")
  assert.equal(gutter.innerHTML, "<span>1</span>")
})

// What the hook draws: `changedLines` put into the lines that are there.
const type = (old, text) => {
  const { from, remove, lines } = changedLines(old, text, markdownLine)
  return { drawn: lines.length, lines: [...old.slice(0, from), ...lines, ...old.slice(from + remove)] }
}
const all = (text) => type([], text).lines

const fixture = JSON.parse(await readFile(new URL("./fixtures/markdown.json", import.meta.url), "utf8"))
const tokensOf = (text) => {
  const merged = []
  all(text).forEach(({ tokens }, index) => {
    for (const [kind, part] of index ? [["text", "\n"], ...tokens] : tokens) {
      if (!part) continue
      if (kind === "text" && merged.at(-1)?.[0] === "text") merged.at(-1)[1] += part
      else merged.push([kind, part])
    }
  })
  return merged
}

test("Markdown has the same tokens here as on the server", () => {
  for (const { text, tokens } of fixture) assert.deepEqual(tokensOf(text), tokens)
})

test("a key press draws its own line; a fence also what it changes below", () => {
  const text = "# a\n\nb\n```\nc\n```\nd"
  assert.equal(type(all(text), text).drawn, 0)
  assert.equal(type(all(text), text.replace("b", "bb")).drawn, 1)
  assert.equal(type(all(text), `${text}\n`).drawn, 1)
  // The first fence goes: "c" is text again, and the last one opens instead of closing.
  assert.equal(type(all(text), text.replace("```\nc", "c")).drawn, 3)
})

test("after any edit the lines are those of the whole text", () => {
  const parts = ["a", "\n", "```\n", "---\n", "# ", "- ", "~~~", "`", "**b**", ""]
  let seed = 7
  const random = (n) => (seed = (seed * 16807) % 2147483647) % n
  let text = "---\nname: x\n---\ntext\n```\ncode\n```\nend"
  let lines = all(text)
  for (let i = 0; i < 3000; i++) {
    const at = random(text.length + 1)
    text = text.slice(0, at) + parts[random(parts.length)] + text.slice(at + random(6))
    lines = type(lines, text).lines
    assert.deepEqual(lines, all(text))
  }
})

test("tokens reach the page as text, never as HTML", () => {
  const made = []
  globalThis.document = {
    createElement: () => {
      const el = { append: (...parts) => el.children.push(...parts), children: [] }
      Object.defineProperty(el, "innerHTML", { set: () => assert.fail("HTML from the text") })
      made.push(el)
      return el
    }
  }
  const [line] = all("**<img src=x onerror=alert(1)>** <script>")
  drawLine(line)
  assert.equal(made[1].textContent, "**<img src=x onerror=alert(1)>**")
  assert.deepEqual(made[0].children, ["", made[1], " <script>", "\n"])
})

test("Enter goes on with a list or a quote and ends an empty item", () => {
  const enter = (before, state = null) => markdownEnter(before, state)
  assert.equal(enter("- one"), "- ")
  assert.equal(enter("  * one"), "  * ")
  assert.equal(enter("9. nine"), "10. ")
  assert.equal(enter("3) x"), "4) ")
  assert.equal(enter("- [x] done"), "- [ ] ")
  assert.equal(enter("> said"), "> ")
  assert.equal(enter("> - said"), "> - ")
  assert.equal(enter("- "), "")
  assert.equal(enter("> "), "")
  for (const plain of ["", "text", "-none", "  indented", "[x] y", "# head"]) assert.equal(enter(plain), null)
  assert.equal(enter("- code", "```"), null)
})

test("text that invites a regex to try everything is done quickly", () => {
  for (const part of ["*", "**a ", "_a", "`", "``a", "[", "[a](", "![", "|", "a_", "- ", "\\", "> ", "#", " ", "a"]) {
    const line = part.repeat(4900 / part.length)
    for (const text of [part.repeat(100000 / part.length), `${line}\n`.repeat(20)]) {
      const start = performance.now()
      all(text)
      markdownEnter(text, null)
      const time = performance.now() - start
      assert.ok(time < 1000, `${part}: ${Math.round(time)} ms`)
    }
  }
})
