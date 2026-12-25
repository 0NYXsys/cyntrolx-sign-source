import { REQUEST_ARRAY_LIMITS } from '@documenso/lib/constants/request-input-limits';
import { z } from 'zod';

import { ZFindTemplatesRequestSchema, ZFindTemplatesResponseSchema } from './schema';

export const ZFindTemplatesInternalRequestSchema = ZFindTemplatesRequestSchema.extend({
  ownerIds: z.array(z.number()).max(REQUEST_ARRAY_LIMITS.items).optional(),
});

export const ZFindTemplatesInternalResponseSchema = ZFindTemplatesResponseSchema;

export type TFindTemplatesInternalRequest = z.infer<typeof ZFindTemplatesInternalRequestSchema>;
export type TFindTemplatesInternalResponse = z.infer<typeof ZFindTemplatesInternalResponseSchema>;
