import { z } from 'zod';
import type { AvatarAppearance } from '../avatar.js';
import { nameSchema } from './text.js';

/** Apara, passa para minúsculas e valida. " Ana@X.com " → "ana@x.com". */
export const emailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .pipe(z.email('e-mail inválido').max(254));
export const passwordSchema = z
  .string()
  .min(8, 'a senha precisa de pelo menos 8 caracteres')
  .max(128);
export const displayNameSchema = nameSchema(2, 32);

export const registerInputSchema = z.object({
  email: emailSchema,
  password: passwordSchema,
  displayName: displayNameSchema,
});
export type RegisterInput = z.infer<typeof registerInputSchema>;

export const loginInputSchema = z.object({
  email: emailSchema,
  password: z.string().min(1).max(128),
});
export type LoginInput = z.infer<typeof loginInputSchema>;

export const updateMeInputSchema = z.object({ displayName: displayNameSchema });
export type UpdateMeInput = z.infer<typeof updateMeInputSchema>;

export interface UserDto {
  id: string;
  email: string;
  displayName: string;
  avatar: AvatarAppearance;
  createdAt: string;
}

export interface AuthResponse {
  accessToken: string;
  /** Validade do access token em segundos. */
  expiresIn: number;
  user: UserDto;
}
