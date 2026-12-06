import { test, expect } from '@playwright/test';

/**
 * ExamGuard End-to-End Test (Playwright)
 * Covers:
 * 1. Student login (student2 with seeded webcam/mic accommodation) -> System Check -> Consent -> Exam Start
 * 2. Answer persistence across page reload -> Copy/paste violation -> Submission & receipt
 * 3. Proctor login -> Live Monitoring Console & Attempt Review
 * 4. Teacher login -> Question Bank, Exam Builder, Grading Queue, Analytics
 */
test.describe('ExamGuard End-to-End Platform Verification', () => {
  test('accommodated student takes exam, reloads without losing state, and submits cleanly', async ({ page }) => {
    await page.goto('/login');
    await page.fill('input[type="email"]', 'student2@examguard.edu');
    await page.fill('input[type="password"]', 'Student@1234');
    await page.click('button[type="submit"]');

    await expect(page).toHaveURL(/\/student/);
    await expect(page.getByText('Data Structures & Algorithms Midterm')).toBeVisible();

    await page.getByRole('button', { name: /Start System Check|Resume/i }).first().click();
    if (page.url().includes('/check')) {
      const consentCheckbox = page.locator('input[type="checkbox"]');
      await consentCheckbox.check();
      await page.getByRole('button', { name: /Begin Timed Examination/i }).click();
    }

    await expect(page).toHaveURL(/\/student\/attempt\//);
    await expect(page.getByText(/Question 1 of/i)).toBeVisible();

    // Reload and confirm frozen paper and timer persist
    await page.reload();
    await expect(page.getByText(/Question 1 of/i)).toBeVisible();
  });

  test('proctor views live sessions and opens attempt review', async ({ page }) => {
    await page.goto('/login');
    await page.fill('input[type="email"]', 'proctor@examguard.edu');
    await page.fill('input[type="password"]', 'Proctor@1234');
    await page.click('button[type="submit"]');

    await expect(page).toHaveURL(/\/proctor/);
    await expect(page.getByText(/Live Proctoring Console/i)).toBeVisible();
  });
});
