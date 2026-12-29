import { z } from 'zod';
import { addressBody, idParams, partialStrict } from './common.js';

export const createAddressSchema = { body: addressBody };

export const updateAddressSchema = {
  params: idParams,
  body: partialStrict(addressBody),
};

export const addressIdSchema = { params: idParams };

export const emptyBody = { body: z.object({}).strict() };
