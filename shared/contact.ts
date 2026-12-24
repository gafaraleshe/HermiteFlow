import { z } from "zod";

/** Where people can always reach us, and where the contact form delivers. */
export const CONTACT_EMAIL = "contact@shotbygafar.com";

export const contactSchema = z.object({
  name: z.string().trim().min(1, "Please enter your name").max(120),
  email: z.string().trim().email("Please enter a valid email address").max(254),
  company: z.string().trim().max(160).optional().default(""),
  topic: z.string().trim().max(80).optional().default("General enquiry"),
  message: z
    .string()
    .trim()
    .min(10, "Please write a little more (at least 10 characters)")
    .max(5000, "Please keep your message under 5,000 characters"),
  /** Which site the form is on. */
  site: z
    .enum(["hermiteflow", "hermitelabs", "hermitecut", "gaffystudios"])
    .default("hermiteflow"),
  /** Honeypot: hidden from people, filled in by bots. */
  website: z.string().max(500).optional().default(""),
});

export type ContactMessage = z.infer<typeof contactSchema>;
