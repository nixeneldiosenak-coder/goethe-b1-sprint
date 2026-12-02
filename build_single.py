from pathlib import Path

root = Path(__file__).resolve().parent
html = (root / "index.html").read_text(encoding="utf-8")
css = (root / "styles.css").read_text(encoding="utf-8")
data_js = (root / "data.js").read_text(encoding="utf-8")
practice_js = (root / "practice.js").read_text(encoding="utf-8")
app_js = (root / "app.js").read_text(encoding="utf-8")

html = html.replace('  <link rel="manifest" href="manifest.json?v=10" />\n', "")
html = html.replace('<link rel="stylesheet" href="styles.css?v=10" />', f"<style>\n{css}\n</style>")
html = html.replace(
    '<script src="data.js?v=10"></script>\n  <script src="practice.js?v=10"></script>\n  <script src="app.js?v=10"></script>',
    f"<script>\n{data_js}\n{practice_js}\n{app_js}\n</script>",
)

out = root / "Goethe-B1-Sprint-HP.html"
out.write_text(html, encoding="utf-8")
print(f"Created {out.name} ({out.stat().st_size} bytes)")
