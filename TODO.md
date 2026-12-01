# TODO

Mark tasks done with ✅ or in-progress with 🕜

- ✅ Esc should close and discard editor changes
- ✅ Ctrl+Enter should OK editor changes
- ✅ Create a "Done" button in the header which exits edit mode
- ✅ Create a publish.ps1 script which copies the example site to ../cawoodm.github.io/cmsfree-example, commits and pushes that repo (add script to package.json)
- ✅ Create a favicon.ico
- GH settings: owner repo and branch should have a GH icon at the end linking to GH in a new tab
- When entering GH settings, fields like repo, branch should turn red if entered values are invalid.
- When creating a new post the body seems to consist of a newline instead of being empty
- Dialogs should be draggable, buttons float at top right
- 🕜 Make the template more dynamic - add a section which fetches content via wildcard and only renders if at least one file exists, to verify add a blog section to the template which looks for blog-\*.md files and will render those to publish/blog/index.html only since they exist in content/blog e.g. blog-1.md
