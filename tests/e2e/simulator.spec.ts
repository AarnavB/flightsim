import { test, expect } from "@playwright/test";

test("loads the Stage 3 FlightSim world and instrument HUD", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByText("PROJECT", { exact: false }).first()).toBeVisible();
  await expect(page.getByText("STAGE 03", { exact: false }).first()).toBeVisible();
  await expect(page.getByLabel("3D flight-simulator viewport. Drag to look, use W A S D to move.")).toBeVisible();
  await expect(page.getByRole("region", { name: "Simulated flight instruments" })).toBeVisible();
});

test("opens streaming diagnostics", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Streaming diagnostics" }).click();
  await expect(page.getByText("Streaming diagnostics").last()).toBeVisible();
});

test("changes the graphics profile", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("combobox", { name: "Graphics quality" }).selectOption("High");
  await expect(page.getByRole("combobox", { name: "Graphics quality" })).toHaveValue("High");
});

test("exposes adjustable movement sensitivity", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Open settings" }).click();
  const sensitivity = page.getByRole("slider", { name: "Movement sensitivity" });
  await expect(sensitivity).toHaveValue("1");
  await sensitivity.fill("2");
  await expect(sensitivity).toHaveValue("2");
});

test("shows aircraft controls and the toggleable systems guide", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("complementary", { name: "Aircraft controls" })).toBeVisible();
  await expect(page.getByRole("complementary", { name: "Startup guide" })).toBeVisible();
  await page.getByRole("button", { name: "HIDE STARTUP GUIDE", exact: true }).click();
  await expect(page.getByRole("complementary", { name: "Startup guide" })).toHaveCount(0);
  await page.getByRole("button", { name: "OPEN STARTUP GUIDE" }).click();
  await expect(page.getByRole("complementary", { name: "Startup guide" })).toBeVisible();
});

test("drives engine readiness from system controls rather than a cosmetic switch", async ({ page }) => {
  await page.goto("/");
  const guide = page.getByRole("complementary", { name: "Startup guide" });
  await guide.getByRole("button", { name: "ENABLE MASTER" }).click();
  await guide.getByRole("button", { name: "ENABLE FUEL" }).click();
  await guide.getByRole("button", { name: "ENABLE IGNITION" }).click();
  await guide.getByRole("button", { name: "REQUEST ENGINE START" }).click();
  await expect(guide.getByText("SYSTEMS READY")).toBeVisible({ timeout: 8_000 });
  await expect(page.getByText("ENGINE RUNNING").first()).toBeVisible();
});

test("changes spawn and pauses the simulation", async ({ page }) => {
  await page.goto("/");
  const spawn = page.getByLabel("SIMULATION START");
  await spawn.selectOption("airborne");
  await expect(spawn).toHaveValue("airborne");
  await page.getByRole("button", { name: "PAUSE" }).click();
  await expect(page.getByText("PAUSED").first()).toBeVisible();
  await page.getByRole("button", { name: "RESUME" }).click();
});


test("samples a continuous interpolated aircraft pose without forward/backward reversals", async ({ page }) => {
  await page.goto("/");
  await page.getByLabel("SIMULATION START").selectOption("airborne");
  await page.waitForFunction(() => Boolean((window as Window & { __FLIGHTSIM_FRAME__?: unknown }).__FLIGHTSIM_FRAME__));
  const positions = await page.evaluate(async () => {
    const samples: number[] = [];
    await new Promise<void>((resolve) => {
      const collect = () => {
        const pose = (window as Window & { __FLIGHTSIM_FRAME__?: { z: number } }).__FLIGHTSIM_FRAME__;
        if (pose) samples.push(pose.z);
        if (samples.length >= 90) resolve();
        else requestAnimationFrame(collect);
      };
      requestAnimationFrame(collect);
    });
    return samples;
  });
  expect(positions.length).toBe(90);
  expect(positions[positions.length - 1]).toBeLessThan(positions[0] - 25);
  const deltas = positions.slice(1).map((value, index) => value - positions[index]);
  // In the airborne spawn, forward motion is toward negative local Z. Small float noise is tolerated.
  expect(Math.min(...deltas)).toBeGreaterThan(-2.5);
  expect(Math.max(...deltas)).toBeLessThan(0.25);
});

test("keyboard pitch and roll inputs change aircraft attitude in the documented direction", async ({ page }) => {
  await page.goto("/");
  await page.getByLabel("SIMULATION START").selectOption("airborne");
  await page.waitForFunction(() => Boolean((window as Window & { __FLIGHTSIM_FRAME__?: unknown }).__FLIGHTSIM_FRAME__));
  const readAttitude = () => page.evaluate(() => {
    const pose = (window as Window & { __FLIGHTSIM_FRAME__?: { pitchDeg: number; bankDeg: number } }).__FLIGHTSIM_FRAME__;
    return pose ? { pitch: pose.pitchDeg, bank: pose.bankDeg } : null;
  });
  const initial = await readAttitude();
  expect(initial).not.toBeNull();

  await page.keyboard.down("ArrowUp");
  await page.waitForTimeout(700);
  await page.keyboard.up("ArrowUp");
  const afterPitch = await readAttitude();
  expect(afterPitch!.pitch).toBeGreaterThan(initial!.pitch);

  await page.keyboard.down("ArrowRight");
  await page.waitForTimeout(700);
  await page.keyboard.up("ArrowRight");
  const afterRoll = await readAttitude();
  expect(afterRoll!.bank).toBeGreaterThan(initial!.bank);
});
