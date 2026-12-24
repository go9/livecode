# LiveCode

LiveCode is a LiveView-native syntax highlighting, autocomplete, snippets, and diagnostics layer for textareas.

**[Try the live demo →](https://lantern-demo.flickercloud.com/livecode)**

[![LiveCode highlighting HTML in a plain textarea, with language and mode switches](https://raw.githubusercontent.com/go9/livecode/main/docs/images/editor.png)](https://lantern-demo.flickercloud.com/livecode)

It is intentionally **not** a full code editor. The browser's native `<textarea>` remains the editing surface, while LiveCode layers language-aware UI around it:

- syntax highlighting mirror
- line numbers
- completion popup
- snippets
- diagnostics
- formatting hooks
- extensible language modules
- tiny JavaScript hook for browser-only primitives like scroll sync and cursor insertion

## Installation

```elixir
def deps do
  [
    {:livecode, "~> 0.1.0"}
  ]
end
```

## Usage

Register the hook in your LiveSocket setup:

```javascript
import {LiveCode} from "../vendor/livecode/livecode"

let liveSocket = new LiveSocket("/live", Socket, {
  hooks: {LiveCode}
})
```

Include the CSS from `priv/static/livecode/livecode.css` in your app.

Render the component:

```elixir
import LiveCode.Editor

<.editor
  id="sql-editor"
  language={LiveCode.Languages.SQL}
  value={@sql}
  context={%{tables: @tables, columns: @columns}}
  phx-change="sql_changed"
/>
```

`value` is the text the editor starts with. From then on the text belongs to the
browser, so there is no need to pass back what `phx-change` sends you.

Cmd/Ctrl+Enter submits the form the editor is in, as its submit button does. An
editor outside a form pushes `livecode:submit` with the text as `value`.

`readonly` renders the highlighted text without a textarea. `wrap` breaks long
lines instead of scrolling sideways, without line numbers.

## Markdown

```elixir
<.editor
  id="post-body"
  name="body"
  language={LiveCode.Languages.Markdown}
  value={@post.body}
  wrap
  preview={:split}
  phx-debounce="300"
>
  <:rendered>{MyApp.Markdown.to_safe_html(@body)}</:rendered>
</.editor>
```

The text stays raw Markdown and is coloured as you type: headings, bold and
italic, code and fences, links, lists, quotes, table bars, and `---` frontmatter
at the top. Enter goes on with a list or a quote; on an empty item it ends it.
Only the lines a key press changes are drawn again, so long texts stay quick.

### A preview your page draws

LiveCode has no Markdown renderer. The `:rendered` slot is the preview: your page
fills it, with the renderer and the styles it uses everywhere else, and it is
patched like the rest of the page. It works for every language, and turns on the
`Code` / `Split` / `Preview` switch.

> **The slot is not sandboxed.** It is part of your page, so escaping and
> sanitizing what people wrote is your job. Have your renderer escape raw HTML,
> or clean its output, before you mark it as safe. The iframe of the HTML preview
> below is not affected.

## Custom languages

Implement `LiveCode.Language`:

```elixir
defmodule MyApp.CELLanguage do
  @behaviour LiveCode.Language

  alias LiveCode.{Completion, Context, Token}

  def tokenize(text, _opts) do
    [%Token{kind: :text, text: text}]
  end

  def completions(%Context{metadata: metadata}, _opts) do
    metadata.variables
    |> Enum.map(&%Completion{label: &1, kind: :variable, insert_text: &1})
  end

  def diagnostics(_text, _opts), do: []
  def snippets(_opts), do: []
  def format(_text, _opts), do: :noop
end
```

## Live preview & view modes

A language can opt into a **live preview**. When it does, the editor shows a
`Code` / `Preview` / `Split` toggle and renders the source — debounced, as you
type — into a **sandboxed `<iframe>`** (no script execution, isolated styles).

Opt in from the Elixir language module with `preview/1`:

```elixir
@impl true
def preview(_opts), do: %LiveCode.Preview{mode: :html, sandbox: true, label: "Preview"}
```

and register the matching client renderer in JS (see below). Languages that
don't implement `preview/1` render code-only exactly as before.

Control the initial view (and turn it off) per editor:

```elixir
<.editor id="html" language={LiveCode.Languages.HTML} value={@html} preview={:split} />
<.editor id="plain" language={LiveCode.Languages.HTML} value={@html} preview={:off} />
```

### Consumer preview transforms

Pre-process the source before it's rendered (resolve placeholders, sanitize,
inject sample data…) by registering a named transform and referencing it:

```javascript
import { registerTransform } from "../vendor/livecode/livecode"

registerTransform("ebay", (text, ctx) => sanitize(resolvePlaceholders(text)))
```

```elixir
<.editor id="ebay" language={LiveCode.Languages.HTML} value={@template} transform="ebay" />
```

## Client-side language rendering (highlight + preview)

A language is a **pair**: an Elixir `LiveCode.Language` module (meaning) and an
optional JS registration (rendering). Highlighting and preview are resolved from
a client registry, so a new language ships its own renderers without patching
the hook:

```javascript
import { registerLanguage } from "../vendor/livecode/livecode"

registerLanguage("mylang", {
  highlight(text) { return htmlString },               // optional
  preview(text, ctx) { return { srcdoc: "<...>" } },   // optional
  diagnostics(text) { return [{ severity, message }] }  // optional
})
```

If each line can be coloured by itself, give `line` instead of `highlight`:

```javascript
registerLanguage("mylang", {
  // `state` is what the line before returned; undefined for the first one.
  line(text, state) { return { tokens: [["keyword", text]], state } },
  // Optional: what the next line starts with, "" to empty this one, null for a plain Enter.
  enter(before, state) { return null }
})
```

Tokens are drawn as text, so there is nothing to escape. They live in a shadow
root; style your own kinds with `.lc-lines::part(mykind)`.

Built-in `sql`, `json`, `html`, and `markdown` renderers are registered automatically
(`html` is previewable).

## First-party languages

- `LiveCode.Languages.SQL`
- `LiveCode.Languages.JSON`
- `LiveCode.Languages.HTML` (previewable)
- `LiveCode.Languages.HEEx` (highlighted by the server only, for `readonly`)
- `LiveCode.Languages.Markdown` (preview with the `:rendered` slot)

## Status

Early MVP. The current implementation proves the core API and shell, with SQL/JSON language packs and static assets. Browser hardening, richer completion context, diagnostics positioning, and Lantern integration are next.
