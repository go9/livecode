defmodule LiveCode.Languages.MarkdownTest do
  use ExUnit.Case, async: true

  alias LiveCode.Languages.Markdown

  # test/livecode_hook_test.mjs reads the same file, so the first paint and the typing agree.
  @fixture "test/fixtures/markdown.json" |> File.read!() |> Jason.decode!()

  for {%{"text" => text, "tokens" => tokens}, index} <- Enum.with_index(@fixture) do
    test "tokens of fixture #{index}" do
      got = Markdown.tokenize(unquote(text))
      assert Enum.map(got, &[to_string(&1.kind), &1.text]) == unquote(tokens)
      assert Enum.map_join(got, & &1.text) == unquote(text)
    end
  end

  test "text that invites a regex to try everything is done quickly" do
    for part <- [
          "*",
          "**a ",
          "_a",
          "`",
          "``a",
          "[",
          "[a](",
          "![",
          "|",
          "a_",
          "- ",
          "\\",
          "> ",
          "#"
        ] do
      text = String.duplicate(part, div(100_000, byte_size(part)))
      # Lines just below the longest that is coloured, too: there the patterns run.
      rows = String.duplicate(String.duplicate(part, div(4_900, byte_size(part))) <> "\n", 20)

      for text <- [text, rows] do
        {time, tokens} = :timer.tc(fn -> Markdown.tokenize(text) end)
        assert Enum.map_join(tokens, & &1.text) == text
        assert time < 2_000_000, "#{part} took #{div(time, 1000)} ms"
      end
    end
  end
end
