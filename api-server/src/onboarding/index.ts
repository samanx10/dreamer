import { Router } from 'express';
import { getOnboardingStatus } from './onboarding.service';

/** Mounted at /api/onboarding in app.ts. requireAuth applied at the mount point. */
export const onboardingRouter = Router();
onboardingRouter.get('/', async (req, res) => {
  res.status(200).json({ onboarding: await getOnboardingStatus(req.user!.id) });
});
