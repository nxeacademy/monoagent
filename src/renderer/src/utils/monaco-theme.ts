/**
 * 'monoagent-neon' Monaco theme — syntax colours harmonised with the UI
 * reference palette (docs/UI_TOKENS.md): deep navy editor, cyan cursor,
 * violet keywords, azure functions/types, emerald strings, gold numbers.
 */
export function defineMonoAgentTheme(monaco: any): void {
  try {
    monaco.editor.defineTheme('monoagent-neon', {
      base: 'vs-dark',
      inherit: true,
      rules: [
        { token: 'comment', foreground: '5F74A3', fontStyle: 'italic' },
        { token: 'keyword', foreground: 'A78BFA' },
        { token: 'string', foreground: '7EE2A8' },
        { token: 'number', foreground: 'F5C542' },
        { token: 'type', foreground: '7DD3FC' },
        { token: 'identifier', foreground: 'D6E4FF' },
        { token: 'delimiter', foreground: '8EA2C9' },
        { token: 'tag', foreground: '38BDF8' },
        { token: 'attribute.name', foreground: '7DD3FC' },
        { token: 'attribute.value', foreground: '7EE2A8' },
      ],
      colors: {
        'editor.background': '#050D1F',
        'editor.foreground': '#D6E4FF',
        'editor.lineHighlightBackground': '#0A1B3D66',
        'editorCursor.foreground': '#09FAFE',
        'editor.selectionBackground': '#1554DD55',
        'editor.inactiveSelectionBackground': '#1554DD2E',
        'editorLineNumber.foreground': '#3D5480',
        'editorLineNumber.activeForeground': '#22D3EE',
        'editorIndentGuide.background1': '#12264D',
        'editorIndentGuide.activeBackground1': '#1E4E79',
        'editorWidget.background': '#060F22',
        'editorWidget.border': '#22D3EE44',
        'editorSuggestWidget.selectedBackground': '#1554DD44',
        'editorHoverWidget.background': '#060F22',
        'editorHoverWidget.border': '#22D3EE44',
        'minimap.background': '#040A18',
        'editorGutter.background': '#050D1F',
        'editorBracketMatch.background': '#1554DD33',
        'editorBracketMatch.border': '#22D3EE66',
      },
    });
    monaco.editor.setTheme('monoagent-neon');
  } catch {}
}
