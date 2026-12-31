import { randomUUID } from "node:crypto";
import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { populateTestWorkspace } from "./fixtures";

test.beforeEach(({ page }) => {
  page.on("pageerror", (error) => expect.soft(error.message, "Unexpected browser error").toBe(""));
});

async function register(page: Page, populated = false) {
  const email = `${randomUUID()}@example.test`;
  const password = randomUUID();
  await page.goto("/signup");
  await page.getByLabel("Brokerage name").fill("Harbor Aviation");
  await page.getByLabel("Your name").fill("Demo Broker");
  await page.getByLabel("Email address").fill(email);
  await page.getByLabel(/Password/).fill(password);
  await page.getByLabel("Invitation code").fill(process.env.AETHER_TEST_INVITE!);
  await expect(page.locator('input[name="examples"]')).toHaveCount(0);
  await page.getByRole("button", { name: "Create your workspace" }).click();
  await expect(page.getByRole("heading", { name: "Dashboard", exact: true })).toBeVisible();
  await expect(page.locator(".aircraft-banner")).toContainText("Add a mandate");
  if (populated) {
    await populateTestWorkspace(email);
    await page.reload();
  }
  return { email, password };
}

async function signIn(page: Page, email: string, password: string) {
  await page.getByLabel("Email address").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("heading", { name: "Dashboard", exact: true })).toBeVisible();
}

async function checkLayout(page: Page, path: string) {
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  const bounds = await page.evaluate(() => ({
    excess: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    small:
      innerWidth > 900
        ? []
        : Array.from(document.querySelectorAll("button, summary, nav a, .primary-button, .secondary-button"))
            .filter((node) => node.checkVisibility())
            .filter((node) => {
              const rect = node.getBoundingClientRect();
              return rect.width < 43.9 || rect.height < 43.9;
            })
            .map((node) => node.getAttribute("aria-label") || node.textContent?.trim().slice(0, 26)),
  }));
  expect.soft(bounds.excess, `Page overflow on ${path}`).toBeLessThanOrEqual(0);
  expect.soft([...new Set(bounds.small)], `Touch targets on ${path}`).toEqual([]);
}

async function checkContrast(page: Page, path: string) {
  const { violations } = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
    .analyze();
  expect
    .soft(
      violations.map((v) => ({ id: v.id, target: v.nodes[0].target, issue: v.nodes[0].failureSummary })),
      path,
    )
    .toEqual([]);
}

test("workspace onboarding, accessible navigation, tour and session lifecycle", async ({ page }, info) => {
  await page.goto("/");
  await expect(page).toHaveURL(/\/login$/);
  await checkLayout(page, "/login");
  if (info.project.name !== "firefox") await checkContrast(page, "login");
  const { email, password } = await register(page);
  const tour = page.getByRole("button", { name: "Guided tour" });
  await tour.click();
  const dialog = page.getByRole("dialog", { name: "Guided tour" });
  await expect(dialog).toBeVisible();
  await page.keyboard.press("ArrowRight");
  await expect(dialog).toContainText("Look up an aircraft");
  await expect(page).toHaveURL(/\/registry$/);
  await page.keyboard.press("Escape");
  await expect(dialog).not.toBeVisible();
  await expect(tour).toBeFocused();
  const sound = page.getByRole("button", { name: "Confirmation sounds" });
  await expect(sound).toHaveAttribute("aria-pressed", "false");
  await sound.click();
  await expect(sound).toHaveAttribute("aria-pressed", "true");
  const playback = () =>
    page.evaluate(() => {
      const audio = document.querySelector("audio");
      return audio?.error ? "failed" : audio?.currentTime ? "playing" : "waiting";
    });
  await expect.poll(playback).not.toBe("waiting");
  if (process.platform === "win32" && info.project.name === "phone" && (await playback()) === "failed") {
    // Windows WebKit's media backend may reject the ephemeral TLS certificate.
    await expect(page.getByRole("status").filter({ hasText: "Sound could not play" })).toBeVisible();
  } else {
    expect(await playback()).toBe("playing");
  }
  await page.reload();
  await expect(page.getByRole("heading", { name: "Aircraft registry", exact: true })).toBeVisible();
  await expect(sound).toHaveAttribute("aria-pressed", "true");
  await sound.click();
  await expect(sound).toHaveAttribute("aria-pressed", "false");
  if (info.project.name === "phone") {
    await page.getByRole("button", { name: "More", exact: true }).click();
    await page.getByRole("link", { name: "Team", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Team", exact: true })).toBeVisible();
    await page.getByRole("button", { name: "More", exact: true }).click();
  }
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page).toHaveURL(/\/login$/);
  await signIn(page, email, password);
});

test("only the test harness populates a new workspace and its records stay isolated", async ({
  page,
  browser,
}, info) => {
  await register(page, true);
  await expect(page.getByText("Sample data", { exact: true }).first()).toBeVisible();
  await expect(page.locator(".aircraft-banner")).toContainText("Northline Capital");
  await expect(page.locator(".aircraft-banner")).toContainText("$28,500,000");
  await expect(page.locator(".metrics")).toContainText("$70.5M");
  await checkLayout(page, "sample desk");
  await checkContrast(page, "sample desk");
  await page.screenshot({ path: info.outputPath("sample.png"), scale: "css", animations: "disabled" });
  await page.getByRole("link", { name: "Review match" }).click();
  await expect(page.locator(".match-row").first()).toContainText("N72LX");
  await expect(page.getByText("$1.5M below ceiling")).toBeVisible();
  await page.goto("/prospect?tab=signals");
  await expect(page.getByText("Watching 4 aircraft")).toBeVisible();
  await expect(page.getByText("Refresh feed")).toHaveCount(0);
  await checkLayout(page, "populated watchlist");
  await checkContrast(page, "populated watchlist");
  const other = await browser.newPage();
  try {
    await register(other);
    await other.getByRole("button", { name: /Search aircraft, owners, deals/ }).click();
    await other.getByRole("dialog").getByRole("textbox").fill("Northline Capital");
    await expect(other.getByText("No workspace matches.")).toBeVisible();
    await other.keyboard.press("Escape");
    await other.goto("/clients");
    await expect(other.getByText("Northline Capital")).toHaveCount(0);
  } finally {
    await other.close();
  }
});

test("revise a mandate, review its listing and check a spec sheet", async ({ page }) => {
  await register(page, true);
  await page.getByRole("link", { name: "Review match" }).click();
  const mandate = page.locator("#mandate");
  const edit = mandate.getByText("Edit mandate");
  const budget = mandate.getByLabel(/Budget ceiling/);
  const save = mandate.getByRole("button", { name: "Save changes" });
  await edit.click();
  await budget.fill("-1");
  await save.click();
  await expect(mandate.getByRole("alert")).toContainText("positive budget");
  await checkLayout(page, "invalid budget");
  await budget.fill("28,499,999");
  await save.click();
  await expect(mandate.getByText(/No aircraft meet/)).toBeVisible();
  await page.reload();
  await edit.click();
  await expect(budget).toHaveValue("28499999");
  await budget.fill("$28.5M");
  await save.click();
  await expect(mandate.getByText("At ceiling")).toBeVisible();
  await mandate.getByRole("link", { name: "Contact: Northline acquisitions" }).click();
  await expect(page.locator("#person h2").first()).toHaveText("Northline acquisitions");
  await page.getByRole("link", { name: /Northline Capital.*Falcon 8X mandate/ }).click();
  await expect(mandate.getByText("At ceiling")).toBeVisible();
  await page.goto("/market");
  await expect(page.getByRole("table", { name: "My listings" })).toContainText("N72LX");
  await checkLayout(page, "active listing");
  await checkContrast(page, "active listing");
  await page.goto("/closing");
  await page
    .getByLabel("Paste the document text")
    .fill("2019 Dassault Falcon 8X N72LX. Serial 10002. Asking $28.5M.");
  await page.getByRole("button", { name: "Check document" }).click();
  await expect(page.getByText(/price in the document matches/)).toBeVisible();
  await checkLayout(page, "document comparison");
  await checkContrast(page, "document comparison");
});

test("mission screen, seller price evidence and international watchlist", async ({ page }) => {
  await register(page, true);
  await page.goto("/market");
  const listings = page.getByRole("table", { name: "My listings" });
  await listings.getByText("Update ask", { exact: true }).click();
  await listings.getByLabel("Seller confirmation date").fill("2026-01-01");
  await listings.getByRole("button", { name: "Save ask" }).click();
  await expect(listings.getByRole("alert")).toContainText("seller reference");
  await listings.getByLabel("Confirmation reference").fill("Owner call");
  await listings.getByRole("button", { name: "Save ask" }).click();
  await expect(listings).toContainText("Broker-confirmed ask");
  await page.goto("/clients?new=1");
  const form = page.locator(".create-panel");
  await form.getByLabel("Buyer name").fill("Route buyer");
  await form.getByLabel("From airport").fill("TEB");
  await form.getByLabel("To airport").fill("KTEB");
  await form.getByLabel("Passengers").fill("16");
  await form.getByLabel("Minimum range (nm)").fill("6450");
  await form.getByLabel("Price evidence").selectOption("confirmed");
  await form.getByRole("button", { name: "Save mandate" }).click();
  await expect(form.getByRole("alert")).toContainText("different airports");
  await form.getByLabel("To airport").fill("LHR");
  await form.getByRole("button", { name: "Save mandate" }).click();
  const selected = page.locator("#mandate");
  await expect(selected.getByText("KTEB → EGLL", { exact: true })).toBeVisible();
  await expect(selected.getByText(/2,994 nm great-circle/)).toBeVisible();
  await expect(selected.locator(".match-row")).toHaveCount(1);
  await expect(selected.locator(".match-row")).toContainText("Broker-confirmed ask");
  await expect(selected.locator(".match-row")).toContainText("Owner call");
  await checkLayout(page, "route results");
  await checkContrast(page, "route results");
  await page.goto("/clients?new=1");
  await form.getByLabel("Buyer name").fill("International buyer");
  await form.getByLabel("Coverage").selectOption("world");
  await form.getByLabel("Non-US country").fill("Switzerland");
  await form.getByLabel("Model", { exact: true }).fill("G-550");
  await form.getByRole("button", { name: "Save mandate" }).click();
  await expect(selected.locator(".match-row")).toContainText("HB-TEST");
  await expect(selected.locator(".match-row")).toContainText("Price unknown");
  await selected.getByRole("button", { name: "Watch", exact: true }).click();
  await expect(page.getByText("Aircraft added to watchlist.")).toBeVisible();
  await page.goto("/prospect?tab=signals");
  await expect(page.getByText("HB-TEST", { exact: true })).toBeVisible();
});

async function addTeammate(page: Page, name: string, role: "member" | "admin") {
  const email = `${randomUUID()}@example.test`;
  const password = randomUUID();
  await page.getByLabel("Name", { exact: true }).fill(name);
  await page.getByLabel("Work email").fill(email);
  await page.getByLabel("Initial password").fill(password);
  await page.getByRole("combobox", { name: "Role" }).selectOption(role);
  await page.getByRole("button", { name: "Add member", exact: true }).click();
  await expect(page.getByRole("button", { name: `Remove ${name}` })).toBeVisible();
  return { email, password };
}

test("admins can manage members but not owners or other admins", async ({ page, browser }) => {
  await register(page);
  await page.goto("/team");
  const add = page.locator("summary").filter({ hasText: "Add member" });
  await add.click();
  const account = await addTeammate(page, "First Admin", "admin");
  await add.click();
  await addTeammate(page, "Second Admin", "admin");
  const admin = await browser.newPage();
  try {
    await admin.goto("/login");
    await signIn(admin, account.email, account.password);
    await admin.goto("/team");
    await expect(admin.getByText("Second Admin", { exact: true })).toBeVisible();
    await expect(admin.getByRole("button", { name: /Remove / })).toHaveCount(0);
    await admin.locator("summary").filter({ hasText: "Add member" }).click();
    await expect(admin.getByRole("combobox", { name: "Role" }).locator("option")).toHaveText(["Member"]);
    await addTeammate(admin, "New Member", "member");
    admin.once("dialog", (d) => d.accept());
    await admin.getByRole("button", { name: "Remove New Member" }).click();
    await expect(admin.getByText("Member access removed.")).toBeVisible();
    page.once("dialog", (d) => d.accept());
    await page.getByRole("button", { name: "Remove First Admin" }).click();
    await expect(page.getByRole("button", { name: "Remove First Admin" })).toHaveCount(0);
    await admin.reload();
    await expect(admin).toHaveURL(/\/login$/);
  } finally {
    await admin.close();
  }
});

test("member access, password change and removal across two browsers", async ({ page, browser }) => {
  await register(page);
  await page.goto("/team");
  await page.locator("summary").filter({ hasText: "Add member" }).click();
  await checkLayout(page, "expanded member form");
  await checkContrast(page, "expanded member form");
  const { email, password } = await addTeammate(page, "Test Member", "member");
  const remove = page.getByRole("button", { name: "Remove Test Member" });
  await expect(page.getByLabel("Initial password")).not.toBeVisible();
  await checkLayout(page, "new roster");

  const member = await browser.newPage();
  try {
    await member.goto("/login");
    await signIn(member, email, password);
    await member.goto("/team");
    await expect(member.getByText("Change my password")).toBeVisible();
    await expect(member.getByText("Add member")).toHaveCount(0);
    await expect(member.getByRole("button", { name: /Remove / })).toHaveCount(0);
    await member.getByText("Change my password").click();
    await member.getByLabel("Current password").fill(password);
    await member.getByLabel("New password").fill(randomUUID());
    await member.getByRole("button", { name: "Change password" }).click();
    await expect(member.getByText(/Password changed/)).toBeVisible();
    await member.reload();
    await expect(member.locator("main#workspace h1")).toHaveText("Team");
    page.once("dialog", (d) => d.accept());
    await remove.click();
    await expect(remove).toHaveCount(0);
    await member.reload();
    await expect(member).toHaveURL(/\/login$/);
  } finally {
    await member.close();
  }
});

test("aircraft to mandate, owner, follow-up, deal and client report", async ({ page, browser }, info) => {
  await register(page);
  await expect(page.locator(".metrics")).not.toContainText("$70.5M");
  await page.getByRole("button", { name: /Search aircraft, owners, deals/ }).click();
  await page.getByRole("dialog").getByRole("textbox").fill("N10AA");
  await page.getByRole("link", { name: /N10AA.*G550/ }).click();
  await expect(page.getByRole("heading", { name: "N10AA" })).toBeVisible();
  await page.getByRole("button", { name: "Watch", exact: true }).click();
  await expect(page.getByRole("link", { name: "View watchlist" })).toBeVisible();
  await page.getByRole("button", { name: "Add owner" }).click();
  await page.getByRole("link", { name: "View contact" }).click();
  await page.getByRole("button", { name: "Open deal" }).click();
  await page.getByRole("link", { name: "View deal" }).click();
  await page.getByText("Edit deal", { exact: true }).click();
  await page.getByLabel("Value (USD)").fill("$21.5M");
  await page.getByRole("button", { name: "Save value" }).click();
  await expect(page.locator(".deal-value")).toHaveText("$21,500,000");
  await page.getByRole("combobox", { name: "Stage" }).selectOption("offer");
  await page.getByRole("button", { name: "Move deal" }).click();
  await expect(
    page
      .locator(".deal-column")
      .filter({ has: page.getByRole("heading", { name: /Offer 1/ }) })
      .locator(".deal-card"),
  ).toBeVisible();
  await page.goto("/clients");
  await page.getByLabel("Buyer name").fill("Example Partners");
  await page.getByLabel("Model", { exact: true }).fill("G550");
  await page.getByLabel(/Budget ceiling/).fill("$75M");
  await page.getByRole("button", { name: "Save mandate" }).click();
  await expect(page.getByRole("link", { name: "View aircraft" })).toBeVisible();
  await page.goto("/");
  await expect(page.locator(".aircraft-banner")).toContainText("Example Partners");
  await expect(page.locator(".aircraft-banner")).toContainText("N10AA");
  await expect(page.locator(".metrics")).toContainText("$21.5M");
  await expect(page.locator(".activity")).toContainText("6 observed sessions");
  await checkLayout(page, "populated dashboard");
  await checkContrast(page, "populated dashboard");
  await page.screenshot({ path: info.outputPath("dashboard.png"), animations: "disabled" });
  await page.getByRole("link", { name: "Review match" }).click();
  await page.getByRole("link", { name: "View aircraft" }).click();
  await page.getByLabel(/Message to your client/).fill("For review only");
  await page.getByRole("button", { name: "Create client link" }).click();
  const link = page.getByRole("link", { name: "View report" });
  await expect(link).toBeVisible();
  const recipient = await browser.newContext();
  const report = await recipient.newPage();
  const url = await link.getAttribute("href");
  await report.goto(url!);
  await expect(report.getByText("For review only", { exact: false })).toBeVisible();
  await checkLayout(report, "share");
  await checkContrast(report, "share");
  page.once("dialog", (d) => d.accept());
  await page.getByRole("button", { name: "Revoke" }).click();
  await expect(link).toHaveCount(0);
  await report.reload();
  await expect(report.getByText("Page unavailable")).toBeVisible();
  await recipient.close();
  await page.goto("/");
  await page
    .locator(".queue-preview")
    .getByRole("link", { name: /Test Air Holdings/ })
    .click();
  await expect(page.getByLabel("Call outcome")).toBeVisible();
  await checkLayout(page, "call form");
  await checkContrast(page, "call form");
  await page.getByLabel("Call outcome").selectOption("connected");
  await page.getByLabel("Owner response for N10AA").selectOption("open");
  await page.getByLabel(/Follow-up date/).fill("2099-06-01");
  await page.getByRole("button", { name: "Save call" }).click();
  const callback = page.getByRole("link", { name: "Test Air Holdings 2099-06-01" });
  await expect(callback).toBeVisible();
  await callback.click();
  await expect(page.locator("#person")).toContainText("2099-06-01");
  await expect(page.locator("#person")).toContainText("Open to a sale");
  await page.getByText("Edit contact details").click();
  await page.locator("#person").getByLabel("Name", { exact: true }).fill("Test Air Group");
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.locator("#person h2").first()).toHaveText("Test Air Group");
  await page.goto("/pipeline");
  await expect(page.locator(".deal-card h3")).toHaveText("Test Air Group");
});

test("review and sign a disposable sample without a mail account", async ({ page, browser }, info) => {
  await register(page);
  await page.goto("/closing?tab=esign");
  await page.getByLabel(/Document \(PDF/).setInputFiles({
    name: "sample.txt",
    mimeType: "text/plain",
    buffer: Buffer.from("Fictional document, browser test only."),
  });
  await page.getByLabel(/legal name/).fill("Test Pilot");
  await page.getByRole("button", { name: "Create sign link" }).click();
  const link = page.getByRole("link", { name: "Open document" });
  await expect(link).toBeVisible();
  const recipient = await browser.newContext();
  try {
    const signer = await recipient.newPage();
    await signer.goto((await link.getAttribute("href"))!);
    await expect(signer.getByText("Fictional document, browser test only.")).toBeVisible();
    await checkLayout(signer, "sign");
    if (info.project.name === "desktop") await checkContrast(signer, "sign");
    await signer.getByLabel("Full legal name").fill("Test");
    await signer.getByRole("button", { name: "Use typed name as signature" }).click();
    await signer.getByLabel("Full legal name").fill("Test Pilot");
    await expect(signer.getByRole("button", { name: "Sign test document" })).toBeDisabled();
    await signer.getByRole("button", { name: "Use typed name as signature" }).click();
    await signer.getByRole("checkbox").check();
    await signer.getByRole("button", { name: "Sign test document" }).click();
    await expect(signer.getByRole("heading", { name: "Signature recorded" })).toBeVisible();
    await signer.reload();
    await expect(signer.getByText("Original document fingerprint")).toBeVisible();
  } finally {
    await recipient.close();
  }
  await page.reload();
  await expect(page.getByText(/1 signed · 1 total/)).toBeVisible();
});

test("workspace pages reflow and expose named controls", async ({ page }, info) => {
  await register(page);
  const pages = {
    "/": "Dashboard",
    "/registry?q=G550": "Aircraft registry",
    "/registry/N10AA": "N10AA",
    "/clients": "Buyers",
    "/contacts": "Contacts",
    "/prospect": "Daily brief",
    "/prospect?tab=signals": "Daily brief",
    "/prospect?tab=intel": "Daily brief",
    "/sequences": "Outreach",
    "/pipeline": "Pipeline",
    "/market": "Market",
    "/market?tab=comps": "Market",
    "/closing": "Deal rooms",
    "/closing?tab=esign": "Deal rooms",
    "/team": "Team",
  };
  for (const [path, heading] of Object.entries(pages)) {
    await page.goto(path);
    await expect(page).toHaveURL(path);
    await expect(page.locator("main#workspace h1")).toHaveText(heading);
    await checkLayout(page, path);
    if (info.project.name !== "firefox") await checkContrast(page, path);
    if (info.project.name === "desktop") {
      for (const width of [320, 768]) {
        await page.setViewportSize({ width, height: 830 });
        await checkLayout(page, `${path} at ${width}`);
      }
      await page.setViewportSize({ width: 1440, height: 900 });
    }
  }
});
