defmodule LiveCode.Editor do
  @moduledoc "HEEx components for LiveCode editors."

  use Phoenix.Component

  alias LiveCode.{Context, Language, Preview, Token}

  attr(:id, :string, required: true)
  attr(:language, :atom, default: LiveCode.Languages.SQL)
  attr(:value, :string, default: "")
  attr(:context, :map, default: %{})
  attr(:opts, :list, default: [])
  attr(:diagnostics, :list, default: [])
  attr(:name, :string, default: "value")
  attr(:form, :string, default: nil)
  attr(:rows, :integer, default: 8)
  attr(:class, :any, default: nil)

  attr(:preview, :atom,
    default: :auto,
    values: [:auto, :code, :split, :preview, :off],
    doc:
      "Initial view when the language is previewable. `:auto` uses the language's default; `:off` hides the preview UI entirely."
  )

  attr(:transform, :string,
    default: nil,
    doc:
      "Name of a client preview transform registered via `LiveCode.registerTransform/2` (applied to the source before the language renders it — e.g. resolve placeholders + sanitize)."
  )

  attr(:readonly, :boolean,
    default: false,
    doc:
      "Render a static, syntax-highlighted, non-editable block (no textarea, completions, or diagnostics). Preview chrome still shows when the language implements preview/1."
  )

  attr(:wrap, :boolean,
    default: false,
    doc:
      "Wrap long lines instead of scrolling sideways, for prose. There are no line numbers then."
  )

  attr(:rest, :global)

  slot(:rendered,
    doc: """
    The preview, drawn by the page itself instead of in the sandboxed iframe, for any language. It is
    part of the page, so what it shows must be safe HTML: escaping and sanitizing are the caller's job.
    """
  )

  @doc """
  Render a textarea-backed LiveCode editor.

  With a `:rendered` slot the page draws the preview, so the text looks there as it does
  wherever the page shows it:

      <.editor id="body" name="body" language={LiveCode.Languages.Markdown} value={@saved} wrap preview={:split}>
        <:rendered>{MyApp.Markdown.to_safe_html(@body)}</:rendered>
      </.editor>

  The textarea belongs to the browser: give `value` the text it starts with, and the slot the
  one your `phx-change` last received. A `value` that follows each change is not wrong, but it
  is highlighted and sent back for nothing.
  """
  def editor(%{readonly: true} = assigns) do
    preview = preview_config(assigns)
    view = initial_view(preview, assigns.preview)

    assigns =
      assigns
      |> assign(:tokens, Language.tokenize(assigns.language, assigns.value, assigns.opts))
      |> assign(:line_numbers, line_numbers(assigns.value))
      |> assign(:preview_config, preview)
      |> assign(:view, view)

    ~H"""
    <div
      id={@id}
      class={[
        "lc-editor",
        "lc-readonly",
        @view && "lc-has-preview",
        @view && "lc-view-#{@view}",
        @wrap && "lc-wrap",
        @class
      ]}
      phx-hook={@view && "LiveCode"}
      phx-update={@view && @rendered == [] && "ignore"}
      data-livecode-root={@view && true}
      data-livecode-language={language_name(@language)}
      data-livecode-preview={@view && @rendered == [] && to_string(@preview_config.mode)}
      data-livecode-preview-label={@view && @preview_config.label}
      data-livecode-sandbox={@view && to_string(@preview_config.sandbox)}
      data-livecode-view={@view}
      data-livecode-value={@view && @value}
      data-livecode-transform={@transform}
      {@rest}
    >
      <.toolbar :if={@view} view={@view} label={@preview_config.label} />
      <div class="lc-body">
        <div class="lc-shell">
          <div :if={!@wrap} class="lc-gutter" aria-hidden="true"><span :for={line <- @line_numbers}>{line}</span></div>
          <pre class="lc-highlight lc-highlight-static"><code><span :for={token <- @tokens} class={token_class(token.kind)}>{token.text}</span></code></pre>
        </div>
        <.pane :if={@view} rendered={@rendered} label={@preview_config.label} />
      </div>
    </div>
    """
  end

  def editor(assigns) do
    language_context = %Context{text: assigns.value, metadata: assigns.context}
    preview = preview_config(assigns)
    view = initial_view(preview, assigns.preview)
    language_diagnostics = Language.diagnostics(assigns.language, assigns.value, assigns.opts)
    diagnostics = assigns.diagnostics ++ language_diagnostics

    assigns =
      assigns
      |> assign(
        :completions,
        Language.completions(assigns.language, language_context, assigns.opts)
      )
      |> assign(:external_diagnostics, assigns.diagnostics)
      |> assign(:language_diagnostics, language_diagnostics)
      |> assign(:has_diagnostics, diagnostics != [])
      |> assign(:invalid?, Enum.any?(diagnostics, &(&1.severity == :error)))
      |> assign(:preview_config, preview)
      |> assign(:view, view)

    ~H"""
    <div
      id={@id}
      class={[
        "lc-editor",
        @view && "lc-has-preview",
        @view && "lc-view-#{@view}",
        @wrap && "lc-wrap",
        @invalid? && "lc-invalid",
        @class
      ]}
      phx-hook="LiveCode"
      phx-update={@rendered == [] && "ignore"}
      data-livecode-root
      data-livecode-language={language_name(@language)}
      data-livecode-preview={@view && @rendered == [] && to_string(@preview_config.mode)}
      data-livecode-preview-label={@view && @preview_config.label}
      data-livecode-sandbox={@view && to_string(@preview_config.sandbox)}
      data-livecode-view={@view}
      data-livecode-transform={@transform}
    >
      <.toolbar :if={@view} view={@view} label={@preview_config.label} />
      <div class="lc-body">
        <.code
          id={@id}
          own={@rendered != []}
          language={@language}
          opts={@opts}
          value={@value}
          completions={@completions}
          name={@name}
          form={@form}
          rows={@rows}
          wrap={@wrap}
          invalid?={@invalid?}
          has_diagnostics={@has_diagnostics}
          rest={Map.put_new(@rest, :"phx-debounce", "blur")}
        />
        <.pane :if={@view} rendered={@rendered} label={@preview_config.label} />
      </div>
      <div
        id={"#{@id}-diagnostics"}
        class="lc-diagnostics"
        data-livecode-diagnostics
        aria-live="polite"
        hidden={not @has_diagnostics}
      >
        <div
          :for={diagnostic <- @external_diagnostics}
          class={["lc-diagnostic", "lc-diagnostic-#{diagnostic.severity}"]}
          data-livecode-persistent-diagnostic
        >
          <span class="lc-diagnostic-severity">{diagnostic.severity}</span>
          <span>{diagnostic.message}</span>
        </div>
        <div
          :for={diagnostic <- @language_diagnostics}
          class={["lc-diagnostic", "lc-diagnostic-#{diagnostic.severity}"]}
        >
          <span class="lc-diagnostic-severity">{diagnostic.severity}</span>
          <span>{diagnostic.message}</span>
        </div>
      </div>
    </div>
    """
  end

  # The text and its colours. A component of its own, so that a change of the preview neither colours
  # the text again nor sends it. With a `:rendered` slot this part is the browser's (`own`), not the root.
  defp code(assigns) do
    assigns =
      assigns
      |> assign(:tokens, first_tokens(assigns))
      |> assign(:line_numbers, line_numbers(assigns.value))

    ~H"""
    <div class="lc-shell" id={@own && "#{@id}-code"} phx-update={@own && "ignore"}>
      <div :if={!@wrap} class="lc-gutter" aria-hidden="true" data-livecode-gutter>
        <span :for={line <- @line_numbers}>{line}</span>
      </div>
      <div class="lc-input-wrap">
        <pre class="lc-highlight" aria-hidden="true"><code data-livecode-highlight><span :for={token <- @tokens} class={token_class(token.kind)}>{token.text}</span></code></pre>
        <textarea
          id={"#{@id}-textarea"}
          name={@name}
          form={@form}
          rows={@rows}
          class="lc-textarea"
          spellcheck="false"
          autocomplete="off"
          autocapitalize="off"
          data-livecode-textarea
          aria-invalid={to_string(@invalid?)}
          aria-describedby={@has_diagnostics && "#{@id}-diagnostics"}
          {@rest}
        >{Phoenix.HTML.Form.normalize_value("textarea", @value)}</textarea>
        <div class="lc-completions" data-livecode-completions hidden>
          <button
            :for={completion <- @completions}
            type="button"
            class="lc-completion"
            data-livecode-insert={completion.insert_text || completion.label}
          >
            <span class="lc-completion-label">{completion.label}</span>
            <span :if={completion.kind} class="lc-completion-kind">{completion.kind}</span>
            <span :if={completion.detail} class="lc-completion-detail">{completion.detail}</span>
          </button>
        </div>
      </div>
    </div>
    """
  end

  # The hook draws the text again as soon as it runs. Until then only the first rows are seen, and
  # colours for all of a long text would be several times its size.
  defp first_tokens(%{language: language, value: value, opts: opts, rows: rows}) do
    case value |> :binary.matches("\n") |> Enum.at(rows) do
      nil ->
        Language.tokenize(language, value, opts)

      {at, _} ->
        seen = binary_part(value, 0, at)
        rest = binary_part(value, at, byte_size(value) - at)
        Language.tokenize(language, seen, opts) ++ [%Token{kind: :text, text: rest}]
    end
  end

  defp toolbar(assigns) do
    ~H"""
    <div class="lc-toolbar" data-livecode-toolbar role="group" aria-label="Editor view">
      <button
        :for={{view, label} <- [code: "Code", split: "Split", preview: @label]}
        type="button"
        class={["lc-tab", @view == view && "lc-tab-active"]}
        data-livecode-view-btn={view}
        aria-pressed={to_string(@view == view)}
      >
        {label}
      </button>
    </div>
    """
  end

  # The slot keeps its name: LiveView draws a slot again only when it is passed on as what it was.
  defp pane(%{rendered: []} = assigns) do
    ~H"""
    <div class="lc-preview" data-livecode-preview-pane aria-label="Preview"></div>
    """
  end

  defp pane(assigns) do
    ~H"""
    <div class="lc-preview lc-rendered" role="region" aria-label={@label} tabindex="0">
      {render_slot(@rendered)}
    </div>
    """
  end

  defp preview_config(%{rendered: [], language: language, opts: opts}),
    do: Language.preview(language, opts)

  defp preview_config(%{language: language, opts: opts}),
    do: Language.preview(language, opts) || %Preview{}

  # Resolve the initial view from the language's preview capability and the
  # `preview` attr. Returns nil when there is no preview UI (not previewable, or
  # explicitly turned `:off`).
  defp initial_view(nil, _requested), do: nil
  defp initial_view(_preview, :off), do: nil
  defp initial_view(preview, :auto), do: preview.default_view

  defp initial_view(_preview, requested) when requested in [:code, :split, :preview],
    do: requested

  defp line_numbers(""), do: [1]
  defp line_numbers(value), do: 1..(String.split(value, "\n") |> length())

  defp token_class(kind), do: "lc-token lc-token-#{kind}"

  defp language_name(LiveCode.Languages.SQL), do: "sql"
  defp language_name(LiveCode.Languages.JSON), do: "json"
  defp language_name(LiveCode.Languages.HTML), do: "html"
  defp language_name(LiveCode.Languages.HEEx), do: "heex"
  defp language_name(LiveCode.Languages.Markdown), do: "markdown"
  defp language_name(language), do: language |> Module.split() |> List.last() |> String.downcase()
end
