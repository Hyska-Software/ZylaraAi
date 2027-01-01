# Playwright recipes (Python)

Check that Playwright is available before writing a script:

```powershell
python -c "import playwright, sys; print('playwright ok')"
```

If it fails, report the missing dependency instead of running anything.

## Minimal script

```python
from playwright.sync_api import sync_playwright

URL = "http://127.0.0.1:5173"

with sync_playwright() as p:
    browser = p.chromium.launch(headless=True)
    page = browser.new_page(viewport={"width": 1280, "height": 800})
    errors = []
    page.on("console", lambda msg: errors.append(msg.text) if msg.type == "error" else None)
    page.on("pageerror", lambda exc: errors.append(str(exc)))
    page.goto(URL)
    page.wait_for_load_state("networkidle")

    # Act on discovered selectors, then wait for the expected condition.
    page.get_by_role("button", name="Add item").click()
    page.get_by_text("Item added").wait_for(timeout=5000)
    page.screenshot(path="shot-desktop.png", full_page=True)

    print("errors:", errors)
    browser.close()
    if errors:
        raise SystemExit(1)
```

Run it through the helper so the server lifecycle is handled:

```powershell
python "<baseDir>/scripts/with_server.py" --server "npm run dev" --port 5173 -- python test_app.py
```

## Selector order of preference

1. `page.get_by_role("button", name="Save")` — accessible role + name.
2. `page.get_by_label("Email")` for inputs with a real label.
3. `page.get_by_placeholder(...)` / `get_by_text(...)` when stable.
4. `[data-testid="..."]` or an id when the project provides one.
Avoid long CSS chains, nth-child or text that changes with i18n.

## Waiting

- `page.wait_for_selector("text=Saved")`, `expect(locator).to_be_visible()` or
  `page.wait_for_url("**/dashboard")` — poll for the condition.
- `page.wait_for_load_state("networkidle")` after navigation for client-rendered
  apps; then wait for a concrete element.
- Avoid `wait_for_timeout` except as a last resort to let DOM settle.

## Common flows

- **Form**: fill fields by label, click submit, assert the success message and
  that a validation message appears for an invalid input.
- **Navigation**: click a link, wait for URL and heading; assert the tab title.
- **Table/filter**: type into the search box, assert the visible row count and
  empty state text.
- **Dialogs**: click trigger, wait for `role=dialog`, close with Escape and
  assert focus returned to the trigger.
- **Downloads/uploads**: `page.expect_download()` / `set_input_files()`; assert
  the downloaded file name and size.

## Responsive and screenshots

```python
page.set_viewport_size({"width": 390, "height": 844})
page.screenshot(path="shot-mobile.png", full_page=True)
```

Save screenshots under a temp directory (for example `tmp/webapp-testing/`) and
delete them at the end unless the user asked to keep them.

## Failure handling

- Capture the page title/URL, the last console messages and a screenshot on
  failure to explain what happened.
- Report the failing selector/condition and the screenshot path; never report
  success without the assertion output.
