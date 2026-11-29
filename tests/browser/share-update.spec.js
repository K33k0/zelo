import { test, expect } from './fixtures.js';
const challenge = {
  id: 'share',
  name: 'November pushups',
  mode: 'total',
  goal: 100,
  unit: 'reps',
  start: '2026-11-01',
  end: '2026-11-30',
  logs: [{ id: 'l1', date: '2026-11-01', amount: 40, note: 'Private note' }],
};
async function seed(page, items = [challenge]) {
  await page.goto('/');
  await page.evaluate(
    (items) => localStorage.setItem('stride-v1', JSON.stringify({ version: 2, challenges: items })),
    items,
  );
  await page.reload();
}

test('sharing previews a story card and hands the image and caption to Android', async ({
  page,
}) => {
  await page.addInitScript(() => {
    window.__shared = [];
    window.StrideAndroid = {
      getData: () => localStorage.getItem('test-native'),
      saveData: (raw) => (localStorage.setItem('test-native', raw), 1),
      shareImage: (png, text) => window.__shared.push({ png, text }),
    };
  });
  await page.goto('/');
  await page.evaluate(
    (c) =>
      localStorage.setItem(
        'test-native',
        JSON.stringify({ version: 2, revision: 0, challenges: [c] }),
      ),
    challenge,
  );
  await page.reload();
  await page.locator('[data-detail="share"]').first().click();
  await page.getByRole('button', { name: 'Share progress ↗' }).click();
  const preview = page.locator('.share-preview');
  await expect(preview).toBeVisible();
  const size = await preview.evaluate((img) => [img.naturalWidth, img.naturalHeight]);
  expect(size).toEqual([1080, 1920]);
  await page.getByRole('button', { name: 'Share ↗' }).click();
  const shared = await page.evaluate(() => window.__shared);
  expect(shared).toHaveLength(1);
  expect(shared[0].text).toBe('40 of 100 reps on “November pushups”. 40% there. #Zelo');
  expect(shared[0].text).not.toContain('Private note');
  expect(shared[0].png.length).toBeGreaterThan(1000);
});

test('completed challenges offer to share the win; the browser falls back to a download', async ({
  page,
}) => {
  await seed(page, [
    { ...challenge, logs: [{ id: 'l1', date: '2026-11-01', amount: 100, note: '' }] },
  ]);
  await page.locator('[data-nav="challenges"]').first().click();
  await page.getByRole('button', { name: 'Finished' }).click();
  await page.locator('[data-detail="share"]').first().click();
  await page.getByRole('button', { name: 'Share your win ↗' }).click();
  await expect(page.getByRole('heading', { name: 'Share your win' })).toBeVisible();
  await page.evaluate(() => {
    delete Navigator.prototype.canShare;
    delete Navigator.prototype.share;
  });
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Share ↗' }).click();
  expect((await download).suggestedFilename()).toBe('zelo-progress.png');
});

test('GitHub installs show update controls and an available update prompt', async ({ page }) => {
  await page.addInitScript(() => {
    window.__calls = [];
    window.StrideAndroid = {
      getData: () => null,
      saveData: () => 1,
      updateInfo: () =>
        JSON.stringify({ supported: true, store: false, autoCheck: true, current: '2.4.1' }),
      checkForUpdates: () => window.__calls.push('check'),
      installUpdate: () => window.__calls.push('install'),
      skipUpdate: (v) => window.__calls.push('skip ' + v),
      setAutoUpdateCheck: (on) => window.__calls.push('auto ' + on),
    };
  });
  await seed(page);
  await page.locator('#settings').click();
  await expect(page.locator('#update-status')).toHaveText('Zelo 2.4.1');
  await page.getByRole('button', { name: 'Check for updates' }).click();
  await page.getByLabel('Check for new versions automatically').uncheck();
  expect(await page.evaluate(() => window.__calls)).toEqual(['check', 'auto false']);
  await page.evaluate(() =>
    window.updateStatus({
      state: 'available',
      release: {
        version: '2.5.0',
        notes: 'Faster logging',
        page: 'https://github.com/K33k0/zelo/releases/tag/v2.5.0',
      },
    }),
  );
  await expect(page.getByText('Zelo 2.5.0 is available')).toBeVisible();
  await page.getByRole('button', { name: 'Update now' }).click();
  expect(await page.evaluate(() => window.__calls)).toContain('install');
  await page.evaluate(() =>
    window.updateStatus({
      state: 'error',
      message: 'The download couldn’t be verified, so it wasn’t installed.',
    }),
  );
  await expect(page.getByText('The download couldn’t be verified')).toBeVisible();

  await page.locator('[data-action="close"]').first().click();
  await page.evaluate(() =>
    window.updateStatus({
      state: 'available',
      release: {
        version: '2.5.0',
        notes: '',
        page: 'https://github.com/K33k0/zelo/releases/tag/v2.5.0',
      },
    }),
  );
  await expect(page.getByRole('heading', { name: 'Update available' })).toBeVisible();
  await page.getByRole('button', { name: 'Skip this version' }).click();
  expect(await page.evaluate(() => window.__calls)).toContain('skip 2.5.0');
});

test('Play Store installs never show the GitHub updater', async ({ page }) => {
  await page.addInitScript(() => {
    window.StrideAndroid = {
      getData: () => null,
      saveData: () => 1,
      updateInfo: () =>
        JSON.stringify({ supported: false, store: true, autoCheck: true, current: '2.4.1' }),
    };
  });
  await seed(page);
  await page.locator('#settings').click();
  await expect(page.getByText('updates arrive through Google Play')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Check for updates' })).toHaveCount(0);
});
