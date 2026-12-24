// LiveCode editor hook.
//
// A language is a PAIR: an Elixir `LiveCode.Language` module (server meaning —
// tokens/completions/diagnostics/snippets/format/preview-config) and an optional
// CLIENT registration here (rendering — highlight + preview). Register one with:
//
//   import { registerLanguage } from ".../livecode.js"
//   registerLanguage("mylang", {
//     highlight(text) { return htmlString },                 // optional
//     preview(text, ctx) { return { srcdoc: "<...>" } },     // optional
//     diagnostics(text) { return [{ severity, message }] },  // optional
//   })
//
// A language that can colour one line at a time gives `line` instead of
// `highlight`, and a key press then redraws only the lines it changed:
//
//   line(text, state) { return { tokens: [["heading", text]], state } }
//
// `state` is what the line before returned (undefined for the first line), such
// as "inside a fence". Tokens are drawn as text, so there is nothing to escape.
// `enter(before, state)` may answer Enter: what the next line starts with, "" to
// empty this one, or null for a plain Enter.
//
// Consumers can also register a named PREVIEW TRANSFORM applied to the source
// before the language renders it (resolve placeholders, sanitize, etc.):
//
//   import { registerTransform } from ".../livecode.js"
//   registerTransform("ebay", (text, ctx) => sanitize(resolvePlaceholders(text)))
//
// and reference it from the editor component with `transform="ebay"`.

const registry = {}
const transforms = {}

export function registerLanguage(name, def) {
  registry[name] = { ...(registry[name] || {}), ...def }
}

export function registerTransform(name, fn) {
  transforms[name] = fn
}

const escape = (text) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
const tokenSpan = (kind, text) => `<span class="lc-token lc-token-${kind}">${escape(text)}</span>`

function highlightGeneric(text, re, classify) {
  let html = ""
  let last = 0
  for (const match of text.matchAll(re)) {
    if (match.index > last) html += escape(text.slice(last, match.index))
    html += tokenSpan(classify(match[0]), match[0])
    last = match.index + match[0].length
  }
  html += escape(text.slice(last))
  return html
}

function highlightSql(text) {
  const keywords = new Set("alter analyze and as asc begin by case cast check column commit constraint create delete desc distinct drop else end except explain false foreign from full group having in index inner insert intersect into is join key left limit not null on or order outer primary references returning right rollback select set table then true union unique update values view where with".split(" "))
  const re = /(--.*$|\/\*[\s\S]*?\*\/|'(?:''|[^'])*'|"(?:""|[^"])*"|\b\d+(?:\.\d+)?\b|[A-Za-z_][A-Za-z0-9_$]*|<=|>=|<>|!=|\|\||::|[+\-*\/=<>.,;()])/gm
  return highlightGeneric(text, re, (part) => {
    const lower = part.toLowerCase()
    if (part.startsWith("--") || part.startsWith("/*")) return "comment"
    if (part.startsWith("'")) return "string"
    if (part.startsWith('"')) return "identifier"
    if (/^\d/.test(part)) return "number"
    if (keywords.has(lower)) return "keyword"
    if (/^[+\-*\/=<>.,;()|:!]+$/.test(part)) return "operator"
    return "identifier"
  })
}

function highlightJson(text) {
  const re = /("(?:\\.|[^"])*"|-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?|true|false|null|[{}\[\]:,])/gm
  return highlightGeneric(text, re, (part) => {
    if (part.startsWith('"')) return "string"
    if (part === "true" || part === "false") return "boolean"
    if (part === "null") return "null"
    if (/^-?\d/.test(part)) return "number"
    if (/^[{}\[\]]$/.test(part)) return "bracket"
    if (/^[:,]$/.test(part)) return "operator"
    return "text"
  })
}

function highlightHtml(text) {
  const segRe = /<!--[\s\S]*?-->|<[^>]*>/g
  const tagRe = /<\/?|\/?>|"[^"]*"|'[^']*'|[A-Za-z_:][\w.:-]*|=|\s+|./g
  let html = ""
  let last = 0
  for (const match of text.matchAll(segRe)) {
    if (match.index > last) html += tokenSpan("text", text.slice(last, match.index))
    const segment = match[0]
    if (segment.startsWith("<!--")) {
      html += tokenSpan("comment", segment)
    } else {
      let expectName = true
      for (const tag of segment.matchAll(tagRe)) {
        const part = tag[0]
        if (part === "<" || part === "</") { expectName = true; html += tokenSpan("bracket", part) }
        else if (part === ">" || part === "/>") { html += tokenSpan("bracket", part) }
        else if (part.startsWith('"') || part.startsWith("'")) { html += tokenSpan("string", part) }
        else if (part === "=") { html += tokenSpan("operator", part) }
        else if (/^[A-Za-z_:][\w.:-]*$/.test(part)) {
          if (expectName) { expectName = false; html += tokenSpan("tag", part) }
          else { html += tokenSpan("attribute", part) }
        }
        else { html += escape(part) }
      }
    }
    last = match.index + segment.length
  }
  if (last < text.length) html += tokenSpan("text", text.slice(last))
  return html
}

// The same rules as `LiveCode.Languages.Markdown`; test/fixtures/markdown.json holds both to the same tokens.
// Every part stops at the character that could start it again, so the time grows with the length of the
// line and not with its square. Longer lines (a pasted image, minified code) stay plain all the same.
const MARKDOWN_MAX_LINE = 5000
const MARKDOWN_INLINE = /\\[\\`*_\[\]<>|]|`{1,3}[^`]+`{1,3}|!?\[[^\[\]]*\]\([^()]*\)|https?:\/\/[^\s<>()|]+|\*{1,3}(?=[^\s*])[^*]+\*{1,3}|_{1,3}(?=[^\s_])[^_]+_{1,3}(?![A-Za-z0-9_])|[A-Za-z0-9]+(?:_+[A-Za-z0-9]+)*_*|\|/g

function markdownInline(text, table) {
  const tokens = []
  let last = 0
  for (const { 0: part, index } of text.matchAll(MARKDOWN_INLINE)) {
    let kind = null
    if (part[0] === "`") kind = "code"
    else if (/^(!?\[|https?:\/\/)/.test(part)) kind = "link"
    else if (/^(\*\*|__)/.test(part)) kind = "strong"
    else if (/^[*_]/.test(part)) kind = "emphasis"
    else if (part === "|" && table) kind = "operator"
    if (!kind) continue
    tokens.push(["text", text.slice(last, index)], [kind, part])
    last = index + part.length
  }
  tokens.push(["text", text.slice(last)])
  return tokens
}

function markdownLine(text, state = "start") {
  if (state === "start") {
    if (/^---\s*$/.test(text)) return { tokens: [["comment", text]], state: "front" }
    state = null
  }
  if (state === "front") {
    if (/^---\s*$/.test(text)) return { tokens: [["comment", text]], state: null }
    const field = text.match(/^([A-Za-z0-9_-]+)(:)(.*)$/s)
    return { tokens: field ? [["attribute", field[1]], ["operator", field[2]], ["text", field[3]]] : [["text", text]], state }
  }
  if (state) {
    const marks = text.match(/^\s*(`{3,}|~{3,})\s*$/)
    return { tokens: [["code", text]], state: marks?.[1].startsWith(state) ? null : state }
  }
  if (text.length > MARKDOWN_MAX_LINE) return { tokens: [["text", text]], state }
  const fence = text.match(/^\s*(`{3,}(?=[^`]*$)|~{3,})/)
  if (fence) return { tokens: [["code", text]], state: fence[1] }
  if (/^ {0,3}#{1,6}(?:\s|$)/.test(text)) return { tokens: [["heading", text]], state }
  if (/^ {0,3}([-*_])(?:\s*\1){2,}\s*$/.test(text)) return { tokens: [["operator", text]], state }
  if (/^ {0,3}>/.test(text)) return { tokens: [["quote", text]], state }
  const item = text.match(/^(\s*)([-*+]|\d{1,9}[.)])(?=\s)(.*)$/s)
  if (item) return { tokens: [["text", item[1]], ["keyword", item[2]], ...markdownInline(item[3], false)], state }
  return { tokens: markdownInline(text, /^\s*\|/.test(text)), state }
}

// Enter goes on with a list or a quote, and ends it on an item that is still empty.
function markdownEnter(before, state) {
  if (state && state !== "front") return null
  const [start, quote, marker = "", task = ""] =
    before.match(/^(\s*(?:>\s?)*)((?:[-*+]|\d{1,9}[.)])\s+)?(\[[ xX]\]\s+)?/)
  if (!marker && !quote.includes(">")) return null
  if (start === before) return ""
  const next = marker.replace(/\d+/, (number) => Number(number) + 1)
  return quote + next + (marker && task.replace(/[xX]/, " "))
}

// Which lines to draw again. `old` holds the lines on the page, each with the state before and after it.
// Lines after the change stay, unless a fence that opened or closed above gives them another state.
function changedLines(old, text, line) {
  const next = text.split("\n")
  const both = Math.min(old.length, next.length)
  let from = 0
  while (from < both && old[from].text === next[from]) from++
  let same = 0
  while (same < both - from && old[old.length - 1 - same].text === next[next.length - 1 - same]) same++

  const lines = []
  let state = from ? old[from - 1].after : undefined
  let at = from
  while (at < next.length - same || (at < next.length && old[at - next.length + old.length].before !== state)) {
    const { tokens, state: after } = line(next[at], state)
    lines.push({ text: next[at], before: state, after, tokens })
    state = after
    at++
  }
  return { from, remove: old.length - (next.length - at) - from, lines }
}

function drawLine({ text, tokens }) {
  const el = document.createElement("span")
  el.part = "line"
  for (const [kind, part] of tokens) {
    if (kind === "text") {
      el.append(part)
      continue
    }
    const token = document.createElement("span")
    token.part = kind
    token.textContent = part
    el.append(token)
  }
  el.append("\n") // an empty line keeps its height
  return el
}

function jsonDiagnostics(text) {
  const value = text.trim()
  if (!value) return []
  try {
    JSON.parse(value)
    return []
  } catch (error) {
    return [{ severity: "error", message: error.message }]
  }
}

function renderLineNumbers(gutter, text) {
  const count = text.split("\n").length
  if (!gutter || gutter.childElementCount === count) return
  gutter.innerHTML = Array.from({ length: count }, (_, index) => `<span>${index + 1}</span>`).join("")
}

// Built-in languages. HTML is previewable (renders into a sandboxed iframe).
registerLanguage("sql", { highlight: highlightSql })
registerLanguage("json", { highlight: highlightJson, diagnostics: jsonDiagnostics })
registerLanguage("markdown", { line: markdownLine, enter: markdownEnter })
registerLanguage("html", { highlight: highlightHtml, preview: (text) => ({ srcdoc: text }) })

const PREVIEW_DEBOUNCE_MS = 120

export const LiveCode = {
  mounted() {
    this.resolveRefs()
    if (!this.textarea && !this.previewPane) return
    this.activeCompletion = 0
    this.previewTimer = null
    const persistentDiagnostics = Array.from(
      this.diagnostics?.querySelectorAll("[data-livecode-persistent-diagnostic]") || []
    )
    this.persistentDiagnostics = persistentDiagnostics.map((item) => item.outerHTML).join("")
    this.persistentDiagnosticError = persistentDiagnostics.some((item) =>
      item.classList.contains("lc-diagnostic-error")
    )

    this.items = () => Array.from(this.completions?.querySelectorAll("[data-livecode-insert]") || [])
    this.visibleItems = () => this.items().filter((item) => !item.hidden)

    this.sourceText = () =>
      this.textarea ? this.textarea.value : (this.el.dataset.livecodeValue || "")

    this.renderLines = (value) => {
      const { from, remove, lines } = changedLines(this.lines || [], value, this.lang.line)
      if (!this.lines) {
        // In a shadow root, because rules of the page such as `:has()` and `~` make the browser look at
        // every line again when one is added: 100 ms for a key press in a long text.
        const host = document.createElement("span")
        host.className = "lc-lines"
        this.highlightCode.replaceChildren(host) // instead of the server's drawing
        this.page = host.attachShadow({ mode: "open" })
        this.lines = []
      }
      const drawn = lines.map((line) => ({ ...line, tokens: null, el: drawLine(line) }))
      const before = this.lines[from + remove]?.el || null
      for (const line of this.lines.slice(from, from + remove)) line.el.remove()
      for (const line of drawn) this.page.insertBefore(line.el, before)
      this.lines = [...this.lines.slice(0, from), ...drawn, ...this.lines.slice(from + remove)]
    }

    this.renderHighlight = () => {
      if (!this.highlightCode) return
      const value = this.sourceText()
      if (this.lang.line) {
        this.renderLines(value)
        renderLineNumbers(this.gutter, value)
        this.renderDiagnostics()
        return
      }
      const highlighter = this.lang.highlight || ((text) => escape(text))
      let html = highlighter(value)
      // A textarea reserves a blank line for a trailing newline; a <pre>
      // collapses it. Add one back so the overlay's last line (and the caret on
      // it) stays aligned with the textarea.
      if (value === "" || value.endsWith("\n")) html += "\n"
      this.highlightCode.innerHTML = html

      renderLineNumbers(this.gutter, value)
      this.renderDiagnostics()
    }

    this.renderDiagnostics = () => {
      if (!this.diagnostics || !this.lang.diagnostics) return
      const items = this.lang.diagnostics(this.sourceText())
      const clientDiagnostics = items
        .map(
          (d) =>
            `<div class="lc-diagnostic lc-diagnostic-${d.severity}"><span class="lc-diagnostic-severity">${d.severity}</span><span>${escape(d.message)}</span></div>`
        )
        .join("")
      this.diagnostics.innerHTML = this.persistentDiagnostics + clientDiagnostics
      this.diagnostics.hidden = !this.diagnostics.innerHTML
      const invalid = this.persistentDiagnosticError || items.some((d) => d.severity === "error")
      this.el.classList.toggle("lc-invalid", invalid)
      this.textarea.setAttribute("aria-invalid", String(invalid))
      if (this.diagnostics.hidden) this.textarea.removeAttribute("aria-describedby")
      else this.textarea.setAttribute("aria-describedby", this.diagnostics.id)
    }

    this.currentPrefix = () => {
      const cursor = this.textarea.selectionStart || 0
      // Not the whole text: on a long run of letters this pattern takes the square of its length.
      const before = this.textarea.value.slice(Math.max(0, cursor - 200), cursor)
      const match = before.match(/[A-Za-z0-9_$\."-]+$/)
      return match ? match[0].replace(/^"/, "").toLowerCase() : ""
    }

    this.syncScroll = () => {
      if (this.highlight) {
        this.highlight.scrollTop = this.textarea.scrollTop
        this.highlight.scrollLeft = this.textarea.scrollLeft
      }
      // Keep the line-number gutter locked to the code's vertical scroll.
      if (this.gutter) this.gutter.scrollTop = this.textarea.scrollTop
    }

    this.caretPoint = () => {
      const cursor = this.textarea.selectionStart || 0
      const value = this.textarea.value
      const before = value.slice(0, cursor)
      const after = value.slice(cursor) || " "
      const style = getComputedStyle(this.textarea)
      const mirror = this._caretMirror || document.createElement("div")
      this._caretMirror = mirror
      mirror.className = "lc-caret-mirror"

      const copy = [
        "boxSizing", "width", "height", "overflowX", "overflowY", "borderTopWidth",
        "borderRightWidth", "borderBottomWidth", "borderLeftWidth", "paddingTop", "paddingRight",
        "paddingBottom", "paddingLeft", "fontFamily", "fontSize", "fontWeight", "fontStyle",
        "letterSpacing", "textTransform", "wordSpacing", "lineHeight", "tabSize", "whiteSpace",
        "overflowWrap"
      ]
      copy.forEach((name) => { mirror.style[name] = style[name] })
      mirror.style.position = "fixed"
      mirror.style.left = `${this.textarea.getBoundingClientRect().left}px`
      mirror.style.top = `${this.textarea.getBoundingClientRect().top}px`
      mirror.style.visibility = "hidden"
      mirror.style.pointerEvents = "none"
      mirror.style.zIndex = "-1"

      mirror.innerHTML = `${escape(before)}<span data-lc-caret></span>${escape(after)}`
      if (!mirror.parentNode) document.body.appendChild(mirror)

      const marker = mirror.querySelector("[data-lc-caret]")
      const markerRect = marker.getBoundingClientRect()
      const wrapRect = this.textarea.parentElement.getBoundingClientRect()
      const lineHeight = parseFloat(style.lineHeight) || parseFloat(style.fontSize) * 1.45 || 20

      return {
        left: markerRect.left - wrapRect.left - this.textarea.scrollLeft,
        top: markerRect.top - wrapRect.top + lineHeight - this.textarea.scrollTop
      }
    }

    this.positionCompletions = () => {
      if (!this.completions) return
      const point = this.caretPoint()
      const wrapWidth = this.textarea.clientWidth
      const width = Math.min(420, Math.max(240, wrapWidth - 24))
      const left = Math.min(Math.max(8, point.left), Math.max(8, wrapWidth - width - 8))
      this.completions.style.left = `${left}px`
      this.completions.style.top = `${Math.max(8, point.top + 4)}px`
      this.completions.style.width = `${width}px`
    }

    this.markActive = (index = 0) => {
      const visible = this.visibleItems()
      if (visible.length === 0) return
      this.activeCompletion = Math.max(0, Math.min(index, visible.length - 1))
      this.items().forEach((item) => item.classList.remove("lc-active"))
      visible[this.activeCompletion]?.classList.add("lc-active")
      visible[this.activeCompletion]?.scrollIntoView({ block: "nearest" })
    }

    this.filterCompletions = (force = false) => {
      const prefix = this.currentPrefix()
      const canShow = force || prefix.length >= 2

      this.items().forEach((item) => {
        const label = item.querySelector(".lc-completion-label")?.textContent?.toLowerCase() || ""
        item.hidden = !canShow || (prefix && !label.includes(prefix))
      })

      if (this.visibleItems().length === 0) return false
      this.markActive(0)
      return true
    }

    this.hideCompletions = () => {
      if (this.completions) this.completions.hidden = true
    }

    this.showCompletions = (force = false) => {
      if (!this.completions) return
      if (!this.filterCompletions(force)) {
        this.hideCompletions()
        return
      }
      this.positionCompletions()
      this.completions.hidden = false
    }

    this.replacePrefix = (text) => {
      const cursor = this.textarea.selectionStart || 0
      const value = this.textarea.value
      const before = value.slice(Math.max(0, cursor - 200), cursor)
      const match = before.match(/[A-Za-z0-9_$\."-]+$/)
      const start = match ? cursor - match[0].length : cursor
      const end = this.textarea.selectionEnd || cursor
      this.textarea.value = value.slice(0, start) + text + value.slice(end)
      const next = start + text.length
      this.textarea.setSelectionRange(next, next)
      this.textarea.dispatchEvent(new Event("input", { bubbles: true }))
      this.textarea.focus()
      this.hideCompletions()
    }

    // Enter, as the language answers it. `execCommand` because it is the one way to write into a textarea
    // that the browser can undo.
    this.goOn = (event) => {
      const { selectionStart: cursor, selectionEnd, value } = this.textarea
      // 229: the Enter that ends an IME composition, which Safari sends after it.
      if (!this.lang.enter || cursor !== selectionEnd || event.isComposing || event.keyCode === 229) return
      if (event.shiftKey || event.altKey || event.metaKey || event.ctrlKey) return
      const start = value.slice(0, cursor).lastIndexOf("\n") + 1
      const row = value.slice(0, start).split("\n").length - 1
      const next = this.lang.enter(value.slice(start, cursor), this.lines?.[row]?.before)
      if (next == null) return
      if (next === "") this.textarea.setSelectionRange(start, cursor)
      const done = next === "" ? document.execCommand("delete") : document.execCommand("insertText", false, `\n${next}`)
      if (done) event.preventDefault()
    }

    this.acceptActiveCompletion = () => {
      const item = this.visibleItems()[this.activeCompletion]
      if (!item) return false
      this.replacePrefix(item.dataset.livecodeInsert || item.textContent.trim())
      return true
    }

    // As the browser does it for Enter in an input: with the form's button, and not at all when that is disabled.
    this.submit = () => {
      const { form, value } = this.textarea
      if (!form) return this.pushEventTo(this.el, "livecode:submit", { value })
      const button = [...form.elements].find((field) => field.type === "submit")
      if (!button?.matches(":disabled")) form.requestSubmit(button)
    }

    // ── Preview + view modes ────────────────────────────────────────────
    this.ensureFrame = () => {
      if (this._frame || !this.previewPane) return this._frame
      const frame = document.createElement("iframe")
      frame.className = "lc-preview-frame"
      frame.setAttribute("title", this.el.dataset.livecodePreviewLabel || "Preview")
      // Empty sandbox token = maximum isolation (no script execution, no
      // same-origin). The editor never needs the preview to run scripts.
      if (this.sandbox) frame.setAttribute("sandbox", "")
      this.previewPane.appendChild(frame)
      this._frame = frame
      return frame
    }

    this.renderPreview = () => {
      if (!this.previewMode || !this.previewPane || this.view === "code") return
      let text = this.sourceText()
      const transform = transforms[this.transformName]
      if (transform) {
        try {
          text = transform(text, { el: this.el, language: this.language })
        } catch (error) {
          text = `<pre style="color:#b91c1c">preview transform error: ${escape(String(error))}</pre>`
        }
      }
      const renderer = registry[this.previewMode]?.preview || this.lang.preview
      const result = renderer ? renderer(text, { el: this.el, language: this.language }) : { srcdoc: text }
      const frame = this.ensureFrame()
      if (frame) frame.srcdoc = result.srcdoc != null ? result.srcdoc : result.html != null ? result.html : text
    }

    this.schedulePreview = () => {
      if (!this.previewMode || this.view === "code") return
      clearTimeout(this.previewTimer)
      this.previewTimer = setTimeout(() => this.renderPreview(), PREVIEW_DEBOUNCE_MS)
    }

    this.showView = (view) => {
      this.view = view
      this.el.classList.remove("lc-view-code", "lc-view-split", "lc-view-preview")
      this.el.classList.add(`lc-view-${view}`)
      this.el.dataset.livecodeView = view
      this.toolbar?.querySelectorAll("[data-livecode-view-btn]").forEach((btn) => {
        const active = btn.dataset.livecodeViewBtn === view
        btn.classList.toggle("lc-tab-active", active)
        btn.setAttribute("aria-pressed", String(active))
      })
    }

    this.setView = (view) => {
      this.showView(view)
      if (view !== "code") this.renderPreview()
    }

    // ── Listeners ───────────────────────────────────────────────────────
    if (this.textarea) {
      this.textarea.addEventListener("scroll", () => {
        this.syncScroll()
        if (!this.completions?.hidden) this.positionCompletions()
      })

      this.textarea.addEventListener("input", (event) => {
        this.renderHighlight()
        this.syncScroll()
        this.schedulePreview()

        if (!this.completions?.hidden) this.positionCompletions()
        if (event.isTrusted && this.currentPrefix().length >= 2) this.showCompletions(false)
        else this.hideCompletions()
      })

      this.textarea.addEventListener("keydown", (event) => {
        if (event.defaultPrevented) return // the app has a shortcut of its own for it
        if ((event.metaKey || event.ctrlKey) && event.key === " ") {
          event.preventDefault()
          this.showCompletions(true)
          return
        }

        if ((event.metaKey || event.ctrlKey) && event.key === "Enter") {
          event.preventDefault()
          if (!event.repeat) this.submit()
          return
        }

        if (!this.completions?.hidden) {
          if (event.key === "ArrowDown") {
            event.preventDefault()
            this.markActive(this.activeCompletion + 1)
            return
          }

          if (event.key === "ArrowUp") {
            event.preventDefault()
            this.markActive(this.activeCompletion - 1)
            return
          }

          if (event.key === "Enter" || event.key === "Tab") {
            if (this.acceptActiveCompletion()) event.preventDefault()
            return
          }
        }

        if (event.key === "Enter") this.goOn(event)
        if (event.key === "Escape") this.hideCompletions()
      })
    }

    this.completions?.addEventListener("click", (event) => {
      const item = event.target.closest("[data-livecode-insert]")
      if (!item) return
      this.replacePrefix(item.dataset.livecodeInsert || item.textContent.trim())
    })

    this.toolbar?.addEventListener("click", (event) => {
      const btn = event.target.closest("[data-livecode-view-btn]")
      if (btn) this.setView(btn.dataset.livecodeViewBtn)
    })

    this.renderHighlight()
    this.syncScroll()
    this.hideCompletions()
    if (this.view) this.setView(this.view)
  },

  resolveRefs() {
    this.textarea = this.el.querySelector("[data-livecode-textarea]")
    this.highlight = this.el.querySelector(".lc-highlight")
    this.highlightCode = this.el.querySelector("[data-livecode-highlight]")
    this.gutter = this.el.querySelector("[data-livecode-gutter]")
    this.completions = this.el.querySelector("[data-livecode-completions]")
    this.diagnostics = this.el.querySelector("[data-livecode-diagnostics]")
    this.toolbar = this.el.querySelector("[data-livecode-toolbar]")
    this.previewPane = this.el.querySelector("[data-livecode-preview-pane]")
    this.language = this.el.dataset.livecodeLanguage || "text"
    this.lang = registry[this.language] || {}
    this.previewMode = this.el.dataset.livecodePreview || null
    this.sandbox = this.el.dataset.livecodeSandbox !== "false"
    this.transformName = this.el.dataset.livecodeTransform || null
    this.view = this.el.dataset.livecodeView || (this.previewMode ? "code" : null)
  },

  updated() {
    const view = this.view
    this.resolveRefs()
    // The server knows only the view it began with: a patch of the page keeps the reader's.
    if (view) this.showView?.(view)
    this.renderHighlight?.()
    this.syncScroll?.()
    this.schedulePreview?.()

    if (this.currentPrefix && document.activeElement === this.textarea && this.currentPrefix().length >= 2) {
      this.showCompletions?.(false)
    } else if (this.currentPrefix && this.currentPrefix().length < 2) {
      this.hideCompletions?.()
    }
  },

  destroyed() {
    clearTimeout(this.previewTimer)
    this._caretMirror?.remove()
  }
}

export default LiveCode
