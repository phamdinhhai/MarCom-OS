"""Focused Chromium journey for the local read-only dashboard."""

from pathlib import Path

from playwright.sync_api import expect, sync_playwright


def verify(base, operator):
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(headless=True)
        page = browser.new_page()
        page.goto(base)
        expect(page.get_by_role("heading", name="Sign in")).to_be_visible()
        page.get_by_label("Short-lived user access token").fill(operator)
        page.get_by_role("button", name="Sign in").click()
        expect(page.get_by_role("heading", name="Overview")).to_be_visible()
        page.get_by_label("Reporting date").fill("2026-12-01")
        page.get_by_role("button", name="Apply").click()
        expect(page.get_by_text("100,000,000", exact=True)).to_be_visible()
        expect(page.get_by_text("470,000,000", exact=True)).to_be_visible()
        expect(page.get_by_role("img", name="Revenue and spend trend")).to_be_visible()
        assert page.evaluate("Boolean(window.Chart?.getChart('overview-trend'))")
        with page.expect_download() as download:
            page.get_by_role("link", name="Download summary CSV").click()
        assert download.value.suggested_filename == "marcom-report-summary.csv"
        assert "470000000" in Path(download.value.path()).read_text(encoding="utf-8")
        page.get_by_role("button", name="Run audit").click()
        expect(page.locator("#audit-result")).to_contain_text("Health score:")

        page.get_by_role("link", name="Advertising").click()
        expect(page.get_by_role("heading", name="Advertising performance")).to_be_visible()
        expect(page.get_by_text("Platform conversions").first).to_be_visible()
        page.get_by_label("Search campaigns").fill("Fixture Meta campaign")
        page.get_by_role("button", name="Filter").click()
        expect(page.get_by_text("Fixture Meta campaign", exact=True)).to_be_visible()
        expect(page.get_by_text("Fixture Google campaign", exact=True)).to_have_count(0)

        page.get_by_role("link", name="Integration center").click()
        page.get_by_role("button", name="List products").click()
        expect(page.locator("[data-operation-result]").filter(has_text="661")).to_contain_text("Provider fixture")
        page.get_by_role("button", name="Campaign performance", exact=True).click()
        expect(page.locator("[data-operation-result]").filter(has_text="72000")).to_contain_text("8877")

        page.get_by_role("link", name="CSV data import", exact=True).click()
        page.get_by_label("CSV file").set_input_files({
            "name": "synthetic-ads.csv", "mimeType": "text/csv",
            "buffer": (b"date,source,account,timezone,currency,spend\n"
                       b"2026-12-01,synthetic-meta,act_001,Asia/Ho_Chi_Minh,VND,98000000\n"),
        })
        page.get_by_role("button", name="Preview CSV").click()
        expect(page.locator("#import-result")).to_contain_text("1 valid rows")
        page.get_by_role("button", name="Commit valid rows").click()
        expect(page.locator("#import-result")).to_contain_text("1 database rows changed")
        page.get_by_role("link", name="Overview").click()
        expect(page.get_by_text("98,000,000", exact=True)).to_be_visible()
        page.get_by_role("link", name="CSV data import", exact=True).click()
        page.get_by_label("CSV file").set_input_files(Path(__file__).parent / "fixtures" / "csv" / "ads.csv")
        page.get_by_role("button", name="Preview CSV").click()
        expect(page.get_by_role("button", name="Commit valid rows")).to_be_enabled()
        page.get_by_role("button", name="Commit valid rows").click()
        expect(page.locator("#import-result")).to_contain_text("1 database rows changed")

        page.get_by_role("link", name="Organization settings").click()
        expect(page.get_by_role("heading", name="Organization settings")).to_be_visible()
        expect(page.get_by_text("Disabled", exact=True)).to_be_visible()
        browser.close()
    print("PASS: Chromium login, navigation, provider product listing, CSV preview/commit and organization settings")
