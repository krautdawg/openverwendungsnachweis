import { z } from 'zod';

export const FEEDBACK_KINDS = ['problem', 'idea', 'praise'] as const;

/** Feedback from the web app, mailed to the operator and not stored. */
export const feedbackInput = z.object({
  kind: z.enum(FEEDBACK_KINDS),
  message: z.string().trim().min(5).max(4000),
  wantsReply: z.boolean(),
  /** The page the button was pressed on. */
  page: z.string().max(300),
});
export type FeedbackInput = z.infer<typeof feedbackInput>;
