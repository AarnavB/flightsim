import { test, expect } from "@playwright/test";

test("loads the Stage 3 FlightSim world and instrument HUD", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByText("PROJECT", { exact: false }).first()).toBeVisible();
  await expect(page.getByText("STAGE 03", { exact: false }).first()).toBeVisible();
  await expect(page.getByLabel("3D flight-simulator viewport. Drag to look, use W A S D to move.")).toBeVisible();
  await expect(page.getByRole("region", { name: "Simulated flight instruments" })).toBeVisible();
  await expect(page.getByRole("complementary", { name: "Airport navigation" })).toBeVisible();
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

test("defaults to the cockpit console and exposes synthetic airport navigation", async ({ page }) => {
  await page.goto("/");
  const cockpit = page.getByRole("complementary", { name: "Cockpit initialization controls" });
  await expect(cockpit).toBeVisible();
  await expect(page.getByRole("complementary", { name: "Airport navigation" })).toBeVisible();
  await expect(page.getByRole("complementary", { name: "Startup guide" })).toHaveCount(0);
  await expect(page.getByText("DIRECT-TO GUIDANCE")).toBeVisible();

  await page.getByRole("button", { name: "OPEN STARTUP GUIDE" }).click();
  const guide = page.getByRole("complementary", { name: "Startup guide" });
  await expect(guide).toBeVisible();
  await expect(guide.getByRole("button", { name: "ENABLE MASTER" })).toHaveCount(0);
  await page.getByRole("button", { name: "HIDE STARTUP GUIDE", exact: true }).click();
  await expect(guide).toHaveCount(0);
});

test("switches departure airports and automatically guides to the opposite field", async ({ page }) => {
  await page.goto("/");
  const departure = page.getByLabel("SIMULATION START");
  const navigation = page.getByRole("complementary", { name: "Airport navigation" });
  await expect(navigation.locator(".navigation-destination b")).toHaveText("Northgate International");
  await departure.selectOption("northgate");
  await expect(navigation.locator(".navigation-destination b")).toHaveText("South Bay Airfield");
  await navigation.getByLabel("DESTINATION AIRPORT").selectOption("NGA");
  await expect(navigation.locator(".navigation-destination b")).toHaveText("Northgate International");
});

test("drives engine readiness from cockpit console switches", async ({ page }) => {
  await page.goto("/");
  const cockpit = page.getByRole("complementary", { name: "Cockpit initialization controls" });
  await cockpit.getByRole("button", { name: /MASTER/ }).click();
  await cockpit.getByRole("button", { name: /FUEL SYSTEM/ }).click();
  await cockpit.getByRole("button", { name: /IGNITION/ }).click();
  await cockpit.getByRole("button", { name: /START ENGINE/ }).click();
  await expect(cockpit.getByText("SYSTEMS READY")).toBeVisible({ timeout: 8_000 });
  await expect(cockpit.getByRole("button", { name: "ENGINE RUNNING" })).toBeVisible();
});

test("keyboard bindings adjust elevator trim and flap detents", async ({ page }) => {
  await page.goto("/");
  await page.getByLabel("SIMULATION START").selectOption("airborne");
  await page.locator(".world-viewport canvas").evaluate((canvas: HTMLCanvasElement) => canvas.focus());
  const readControls = () => page.evaluate(() => {
    const controls = (window as Window & { __FLIGHTSIM_CONTROLS__?: { pitchTrim: number; flaps: number } }).__FLIGHTSIM_CONTROLS__;
    return controls ? { pitchTrim: controls.pitchTrim, flaps: controls.flaps } : null;
  });
  await page.waitForFunction(() => Boolean((window as Window & { __FLIGHTSIM_CONTROLS__?: unknown }).__FLIGHTSIM_CONTROLS__));

  await page.keyboard.down("PageUp");
  await page.waitForTimeout(400);
  await page.keyboard.up("PageUp");
  const trimUp = await readControls();
  expect(trimUp!.pitchTrim).toBeGreaterThan(0);

  await page.keyboard.down("PageDown");
  await page.waitForTimeout(700);
  await page.keyboard.up("PageDown");
  const trimDown = await readControls();
  expect(trimDown!.pitchTrim).toBeLessThan(trimUp!.pitchTrim);

  await page.keyboard.press("]");
  await expect.poll(async () => (await readControls())?.flaps ?? 0).toBeGreaterThan(0);
  await page.keyboard.press("[");
  await expect.poll(async () => (await readControls())?.flaps ?? 1).toBe(0);
});

test("cockpit wheel-brake button holds braking input only while pressed", async ({ page }) => {
  await page.goto("/");
  const brake = page.getByRole("button", { name: "Hold to apply wheel brakes" });
  await brake.hover();
  await page.mouse.down();
  await expect.poll(() => page.evaluate(() => {
    return (window as Window & { __FLIGHTSIM_CONTROLS__?: { brake: number } }).__FLIGHTSIM_CONTROLS__?.brake ?? 0;
  })).toBe(1);
  await page.mouse.up();
  await expect.poll(() => page.evaluate(() => {
    return (window as Window & { __FLIGHTSIM_CONTROLS__?: { brake: number } }).__FLIGHTSIM_CONTROLS__?.brake ?? 1;
  })).toBe(0);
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
  const samples = await page.evaluate(async () => {
    const frames: Array<{ z: number; time: number }> = [];
    await new Promise<void>((resolve) => {
      const collect = () => {
        const pose = (window as Window & { __FLIGHTSIM_FRAME__?: { z: number } }).__FLIGHTSIM_FRAME__;
        if (pose) frames.push({ z: pose.z, time: performance.now() });
        if (frames.length >= 12) resolve();
        else requestAnimationFrame(collect);
      };
      requestAnimationFrame(collect);
    });
    return frames;
  });
  expect(samples.length).toBe(12);
  expect(samples[samples.length - 1].z).toBeLessThan(samples[0].z - 8);
  // Account for delayed CI frames: compare distance per elapsed wall-clock time rather than
  // imposing a fixed displacement limit on every requestAnimationFrame callback.
  const speeds = samples.slice(1).map((sample, index) => {
    const elapsedSeconds = (sample.time - samples[index].time) / 1000;
    return (sample.z - samples[index].z) / Math.max(elapsedSeconds, 0.001);
  });
  // Forward flight is toward negative local Z. A positive speed would be a genuine reversal.
  expect(Math.max(...speeds)).toBeLessThan(0.5);
  expect(Math.min(...speeds)).toBeLessThan(-10);
});

test("keyboard pitch and roll inputs change aircraft attitude in the documented direction", async ({ page }) => {
  await page.goto("/");
  await page.getByLabel("SIMULATION START").selectOption("airborne");
  await page.locator(".world-viewport canvas").evaluate((canvas: HTMLCanvasElement) => canvas.focus());
  await page.waitForFunction(() => Boolean((window as Window & { __FLIGHTSIM_FRAME__?: unknown }).__FLIGHTSIM_FRAME__));
  const readAttitude = () => page.evaluate(() => {
    const pose = (window as Window & { __FLIGHTSIM_FRAME__?: { pitchDeg: number; bankDeg: number } }).__FLIGHTSIM_FRAME__;
    return pose ? { pitch: pose.pitchDeg, bank: pose.bankDeg } : null;
  });
  const initial = await readAttitude();
  expect(initial).not.toBeNull();
  await expect.poll(() => page.evaluate(() => document.activeElement?.tagName)).toBe("CANVAS");

  await page.keyboard.down("ArrowUp");
  await page.waitForFunction(() => {
    const debug = window as Window & { __FLIGHTSIM_CONTROLS__?: { pitch: number }; __FLIGHTSIM_FOCUSED__?: boolean };
    return debug.__FLIGHTSIM_FOCUSED__ && (debug.__FLIGHTSIM_CONTROLS__?.pitch ?? 0) > 0.9;
  }, { timeout: 1_500 });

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


test("articulated control-surface meshes follow the timestamped simulation pose", async ({ page }) => {
  await page.goto("/");
  await page.getByLabel("SIMULATION START").selectOption("airborne");
  await page.locator(".world-viewport canvas").evaluate((canvas: HTMLCanvasElement) => canvas.focus());
  await page.waitForFunction(() => Boolean(
    (window as Window & { __FLIGHTSIM_SURFACE_POSE__?: unknown }).__FLIGHTSIM_SURFACE_POSE__
  ));

  const readSurfaces = () => page.evaluate(() => ({
    actual: (window as Window & { __FLIGHTSIM_SURFACE_POSE__?: {
      elevatorRad: number; leftAileronRad: number; rightAileronRad: number;
      rudderRad: number; flapRad: number;
    } }).__FLIGHTSIM_SURFACE_POSE__,
    state: (window as Window & { __FLIGHTSIM_FRAME__?: { controlSurfaces: {
      elevatorRad: number; leftAileronRad: number; rightAileronRad: number;
      rudderRad: number; flapRad: number;
    } } }).__FLIGHTSIM_FRAME__?.controlSurfaces
  }));

  await page.keyboard.down("ArrowUp");
  await expect.poll(async () => (await readSurfaces()).actual?.elevatorRad ?? 0).toBeLessThan(-0.05);
  await page.keyboard.up("ArrowUp");
  const elevator = await readSurfaces();
  expect(elevator.actual?.elevatorRad).toBeCloseTo(elevator.state?.elevatorRad ?? 0, 4);

  await page.keyboard.down("ArrowRight");
  await expect.poll(async () => {
    const surfaces = (await readSurfaces()).actual;
    return (surfaces?.leftAileronRad ?? 0) > 0 && (surfaces?.rightAileronRad ?? 0) < 0;
  }).toBe(true);
  await page.keyboard.up("ArrowRight");

  await page.keyboard.down("d");
  await expect.poll(async () => (await readSurfaces()).actual?.rudderRad ?? 0).toBeGreaterThan(0.05);
  await page.keyboard.up("d");

  const flaps = page.getByLabel("FLAP POSITION · RATE LIMITED");
  await flaps.selectOption("1");
  await expect.poll(async () => (await readSurfaces()).actual?.flapRad ?? 0).toBeGreaterThan(0.1);
  await flaps.selectOption("0");
  await expect.poll(async () => (await readSurfaces()).actual?.flapRad ?? 1).toBeLessThan(0.02);
});
