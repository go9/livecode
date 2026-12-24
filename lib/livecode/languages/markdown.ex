defmodule LiveCode.Languages.Markdown do
  @moduledoc """
  Markdown language module for LiveCode.

  The text stays raw Markdown: headings, emphasis, code, links, lists, quotes,
  table bars and the `---` frontmatter at the top only get a colour.

  It works line by line, as `markdownLine` in `priv/static/livecode/livecode.js`
  does while somebody types, so that a key press redraws one line and not the
  whole text. `test/fixtures/markdown.json` holds both to the same tokens. What
  spans lines, other than a fence and the frontmatter, is not coloured.

  There is no Markdown renderer here. Without the editor's `:rendered` slot the
  editor shows the text only.

  Token kinds: `:heading`, `:strong`, `:emphasis`, `:code`, `:link`, `:quote`,
  `:keyword` (list markers), `:operator` (table bars, rules), `:comment` (fence
  of the frontmatter), `:attribute` (its keys), `:text`.
  """

  @behaviour LiveCode.Language

  alias LiveCode.Token

  # Every part of the patterns stops at the character that could start it again, so
  # the time grows with the length of the line and not with its square.
  # Longer lines (a pasted image, minified code) stay plain all the same.
  @max_line 5_000

  @inline ~r/\\[\\`*_\[\]<>|]|`{1,3}[^`]+`{1,3}|!?\[[^\[\]]*\]\([^()]*\)|https?:\/\/[^\s<>()|]+|\*{1,3}(?=[^\s*])[^*]+\*{1,3}|_{1,3}(?=[^\s_])[^_]+_{1,3}(?![A-Za-z0-9_])|[A-Za-z0-9]+(?:_+[A-Za-z0-9]+)*_*|\|/

  @impl true
  def tokenize(text, _opts \\ []) do
    {lines, _state} = text |> String.split("\n") |> Enum.map_reduce(:start, &line/2)

    lines
    |> Enum.intersperse([{:text, "\n"}])
    |> Enum.concat()
    |> merge()
    |> Enum.map(fn {kind, text} -> %Token{kind: kind, text: text} end)
  end

  # The state is what the line stands in: `:start` for the first one, `:front`,
  # the fence that is open, or nil.
  defp line(text, :start) do
    if text =~ ~r/^---\s*$/, do: {[{:comment, text}], :front}, else: line(text, nil)
  end

  defp line(text, :front) do
    if text =~ ~r/^---\s*$/, do: {[{:comment, text}], nil}, else: {front(text), :front}
  end

  defp line(text, fence) when is_binary(fence) do
    closes? =
      case Regex.run(~r/^\s*(`{3,}|~{3,})\s*$/, text) do
        [_, marks] -> String.starts_with?(marks, fence)
        nil -> false
      end

    {[{:code, text}], if(closes?, do: nil, else: fence)}
  end

  defp line(text, nil) do
    cond do
      String.length(text) > @max_line ->
        {[{:text, text}], nil}

      fence = Regex.run(~r/^\s*(`{3,}(?=[^`]*$)|~{3,})/, text) ->
        {[{:code, text}], List.last(fence)}

      text =~ ~r/^ {0,3}[#]{1,6}(?:\s|$)/ ->
        {[{:heading, text}], nil}

      text =~ ~r/^ {0,3}([-*_])(?:\s*\1){2,}\s*$/ ->
        {[{:operator, text}], nil}

      text =~ ~r/^ {0,3}>/ ->
        {[{:quote, text}], nil}

      item = Regex.run(~r/^(\s*)([-*+]|\d{1,9}[.)])(?=\s)(.*)$/s, text) ->
        [_, indent, marker, rest] = item
        {[{:text, indent}, {:keyword, marker} | inline(rest, false)], nil}

      true ->
        {inline(text, text =~ ~r/^\s*\|/), nil}
    end
  end

  defp front(text) do
    case Regex.run(~r/^([A-Za-z0-9_-]+)(:)(.*)$/s, text) do
      [_, key, colon, value] -> [{:attribute, key}, {:operator, colon}, {:text, value}]
      nil -> [{:text, text}]
    end
  end

  defp inline(text, table?) do
    {parts, last} =
      @inline
      |> Regex.scan(text, return: :index)
      |> Enum.flat_map_reduce(0, fn [{at, size}], last ->
        part = binary_part(text, at, size)
        {[{:text, binary_part(text, last, at - last)}, {kind(part, table?), part}], at + size}
      end)

    parts ++ [{:text, binary_part(text, last, byte_size(text) - last)}]
  end

  defp kind("`" <> _, _table?), do: :code
  defp kind("[" <> _, _table?), do: :link
  defp kind("![" <> _, _table?), do: :link
  defp kind("http://" <> _, _table?), do: :link
  defp kind("https://" <> _, _table?), do: :link
  defp kind("**" <> _, _table?), do: :strong
  defp kind("__" <> _, _table?), do: :strong
  defp kind("*" <> _, _table?), do: :emphasis
  defp kind("_" <> _, _table?), do: :emphasis
  defp kind("|", true), do: :operator
  defp kind(_part, _table?), do: :text

  defp merge(parts) do
    parts
    |> Enum.reject(fn {_kind, text} -> text == "" end)
    |> Enum.chunk_by(&(elem(&1, 0) == :text))
    |> Enum.flat_map(fn
      [{:text, _} | _] = plain -> [{:text, Enum.map_join(plain, &elem(&1, 1))}]
      coloured -> coloured
    end)
  end
end
