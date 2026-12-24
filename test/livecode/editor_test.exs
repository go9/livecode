defmodule LiveCode.EditorTest do
  use ExUnit.Case, async: true

  import Phoenix.Component
  import Phoenix.LiveViewTest
  import LiveCode.Editor

  test "renders textarea, line numbers, tokens, completions, and diagnostics" do
    html =
      render_component(&editor/1,
        id: "json-editor",
        language: LiveCode.Languages.JSON,
        value: "{",
        context: %{},
        opts: [],
        name: "payload",
        rows: 4,
        class: nil
      )

    assert html =~ ~s(id="json-editor")
    assert html =~ ~s(name="payload")
    assert html =~ "lc-token-bracket"
    assert html =~ "lc-completion"
    assert html =~ "lc-diagnostic-error"
    assert html =~ ~s(aria-invalid="true")
  end

  test "gutter carries the scroll-sync hook target" do
    html = render_component(&editor/1, id: "g", language: LiveCode.Languages.SQL, value: "a\nb")
    assert html =~ "data-livecode-gutter"
  end

  test "caller diagnostics remain distinguishable from client-refreshed diagnostics" do
    html =
      render_component(&editor/1,
        id: "external-diagnostic",
        language: LiveCode.Languages.JSON,
        value: "{}",
        diagnostics: [%LiveCode.Diagnostic{message: "Keep <this> warning", severity: :warning}]
      )

    assert html =~ "data-livecode-persistent-diagnostic"
    assert html =~ "Keep &lt;this&gt; warning"
    assert html =~ ~s(aria-describedby="external-diagnostic-diagnostics")
    assert html =~ ~s(aria-live="polite")
  end

  test "a previewable language renders the Code/Preview/Split toolbar + preview pane" do
    html =
      render_component(&editor/1,
        id: "html-editor",
        language: LiveCode.Languages.HTML,
        value: "<h1>hi</h1>"
      )

    assert html =~ "lc-has-preview"
    assert html =~ "lc-view-code"
    assert html =~ "lc-toolbar"
    assert html =~ ~s(role="group")
    assert html =~ ~s(data-livecode-view-btn="code")
    assert html =~ ~s(aria-pressed="true")
    assert html =~ ~s(data-livecode-view-btn="split")
    assert html =~ ~s(data-livecode-view-btn="preview")
    assert html =~ "data-livecode-preview-pane"
    assert html =~ ~s(data-livecode-preview="html")
    assert html =~ ~s(data-livecode-sandbox="true")
  end

  test "non-previewable languages render no preview UI" do
    html =
      render_component(&editor/1,
        id: "sql-editor",
        language: LiveCode.Languages.SQL,
        value: "select 1"
      )

    refute html =~ "lc-toolbar"
    refute html =~ "data-livecode-preview-pane"
    refute html =~ "lc-has-preview"
  end

  test "preview: :off hides preview UI even for a previewable language" do
    html =
      render_component(&editor/1,
        id: "html-off",
        language: LiveCode.Languages.HTML,
        value: "<p>x</p>",
        preview: :off
      )

    refute html =~ "lc-toolbar"
    refute html =~ "data-livecode-preview-pane"
  end

  test "readonly previewable language still shows Code/Preview/Split chrome" do
    html =
      render_component(&editor/1,
        id: "html-ro",
        language: LiveCode.Languages.HTML,
        value: "<h1>hi</h1>",
        readonly: true,
        preview: :preview
      )

    assert html =~ "lc-readonly"
    assert html =~ "lc-has-preview"
    assert html =~ "lc-toolbar"
    assert html =~ ~s(data-livecode-view-btn="preview")
    assert html =~ "data-livecode-preview-pane"
    assert html =~ ~s(data-livecode-sandbox="true")
    assert html =~ ~s(data-livecode-value="&lt;h1&gt;hi&lt;/h1&gt;")
    refute html =~ "lc-textarea"
  end

  test "readonly non-previewable language stays highlight-only" do
    html =
      render_component(&editor/1,
        id: "sql-ro",
        language: LiveCode.Languages.SQL,
        value: "select 1",
        readonly: true
      )

    assert html =~ "lc-readonly"
    refute html =~ "lc-toolbar"
    refute html =~ "data-livecode-preview-pane"
    refute html =~ "phx-hook"
  end

  test "transform attr is wired to the root for consumer preview transforms" do
    html =
      render_component(&editor/1,
        id: "html-tx",
        language: LiveCode.Languages.HTML,
        value: "<p>x</p>",
        transform: "ebay"
      )

    assert html =~ ~s(data-livecode-transform="ebay")
  end

  describe "a preview the page draws" do
    defp markdown(assigns) do
      ~H"""
      <.editor id="md" language={LiveCode.Languages.Markdown} value={@value} {@rest}>
        <:rendered><h1>{@shown}</h1></:rendered>
      </.editor>
      """
    end

    # What a change sends: the parts that are not nil.
    defp dynamic(%Phoenix.LiveView.Rendered{dynamic: dynamic}),
      do: Enum.map(dynamic.(true), &dynamic/1)

    defp dynamic(%Phoenix.LiveView.Comprehension{entries: entries}),
      do: for({_key, _vars, render} <- entries, do: Enum.map(render.(%{}, true), &dynamic/1))

    defp dynamic(other), do: other

    test "is part of the page: the switch, no iframe, and only the text is the browser's" do
      html = render_component(&markdown/1, value: "# a", shown: "<b>", rest: %{preview: :split})

      assert html =~ "lc-view-split"
      assert html =~ ~s(data-livecode-view-btn="preview")
      assert html =~ "<h1>&lt;b&gt;</h1>"
      refute html =~ "data-livecode-preview-pane"
      refute html =~ ~s(data-livecode-preview=)
      assert html =~ ~r/id="md-code"[^>]* phx-update="ignore"/
      assert length(String.split(html, ~s(phx-update="ignore"))) == 2
    end

    defp page(assigns) do
      ~H"""
      <.editor id="md" language={LiveCode.Languages.Markdown} value={@value} preview={:split}>
        <:rendered>{@shown}</:rendered>
      </.editor>
      """
    end

    test "follows the page, without the text being sent again" do
      sent = fn changed ->
        inspect(dynamic(page(%{value: "# start", shown: "new", __changed__: changed})))
      end

      assert sent.(nil) =~ "# start"
      assert sent.(%{shown: true}) =~ "new"
      refute sent.(%{shown: true}) =~ "# start"
    end

    test "is there for reading too" do
      html = render_component(&markdown/1, value: "# a", shown: "a", rest: %{readonly: true})

      assert html =~ "<h1>a</h1>"
      refute html =~ "<textarea"
      refute html =~ ~s(phx-update="ignore")
    end

    test "without it Markdown is text only" do
      html = render_component(&editor/1, id: "md", language: LiveCode.Languages.Markdown)
      refute html =~ "lc-toolbar"
      assert html =~ ~s(phx-update="ignore")
    end
  end

  test "only the rows that are seen first are coloured by the server; the text is whole" do
    value = String.duplicate("# a\n", 5)

    html =
      render_component(&editor/1,
        id: "l",
        language: LiveCode.Languages.Markdown,
        value: value,
        rows: 2
      )

    assert length(String.split(html, "lc-token-heading")) == 4
    [_, drawn] = Regex.run(~r/<code[^>]*>(.*?)<\/code>/s, html)
    assert String.replace(drawn, ~r/<[^>]+>/, "") == value
  end

  test "wrap leaves the line numbers out" do
    html = render_component(&editor/1, id: "w", value: "a", wrap: true)
    assert html =~ "lc-wrap"
    refute html =~ "lc-gutter"
  end

  test "the caller's debounce counts, and a first empty line stays" do
    html = render_component(&editor/1, id: "d", value: "\na", rest: %{"phx-debounce": "300"})
    assert html =~ ~s(phx-debounce="300")
    refute html =~ ~s(phx-debounce="blur")
    assert html =~ ">\n\na</textarea>"

    assert render_component(&editor/1, id: "d", value: "") =~ ~s(phx-debounce="blur")
  end
end
