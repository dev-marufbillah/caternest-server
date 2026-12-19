import 'dotenv/config';
import { z } from 'zod';
const schema = z.object({ PORT: z.coerce.number().int().positive().default(4000), CLIENT_ORIGIN: z.string().url().default('http://localhost:3000') });
export const config = schema.parse(process.env);
