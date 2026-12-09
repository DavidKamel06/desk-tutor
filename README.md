# Desk Tutor camera

A Claude desktop extension: hold your notebook up to the Mac's camera and Claude
scans it (flattened to A4) and tutors you from it. A live preview window shows
whether the page is in frame and coaches you ("Higher, to the left", "Closer",
"Keep still").

- `claude-plugin/`: the extension (MCP server + Swift camera helper). See its README.
- `src/lib/`: page detection and flattening it uses (corner codes, outline, homography, guidance).
- `src/test/`: tests for that code (`npm install && npm test`).
