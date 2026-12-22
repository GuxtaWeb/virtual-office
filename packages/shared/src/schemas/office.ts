import { z } from 'zod';
import type { AvatarAppearance } from '../avatar.js';
import { officeMapSchema, type OfficeMapData } from '../map.js';
import { nameSchema } from './text.js';

export const OFFICE_ROLES = ['OWNER', 'ADMIN', 'MEMBER'] as const;
export type OfficeRole = (typeof OFFICE_ROLES)[number];

export const officeNameSchema = nameSchema(2, 48);

export const createOfficeInputSchema = z.object({ name: officeNameSchema });
export type CreateOfficeInput = z.infer<typeof createOfficeInputSchema>;

export const updateOfficeInputSchema = z.object({ name: officeNameSchema });
export type UpdateOfficeInput = z.infer<typeof updateOfficeInputSchema>;

export const updateMemberInputSchema = z.object({ role: z.enum(['ADMIN', 'MEMBER']) });
export type UpdateMemberInput = z.infer<typeof updateMemberInputSchema>;

export const createInviteInputSchema = z.object({
  expiresInHours: z.int().min(1).max(720).default(168),
  maxUses: z.int().min(1).max(100).default(10),
});
export type CreateInviteInput = z.infer<typeof createInviteInputSchema>;

export const saveMapInputSchema = z.object({
  /** Versão em que a edição se baseou. Diferente da atual → 409 CONFLICT. */
  baseVersion: z.int().min(1),
  map: officeMapSchema,
});
export type SaveMapInput = z.infer<typeof saveMapInputSchema>;

export interface OfficeDto {
  id: string;
  name: string;
  /** Papel de quem está pedindo. */
  role: OfficeRole;
  memberCount: number;
  createdAt: string;
}

export interface OfficeDetailDto extends OfficeDto {
  mapVersion: number;
  map: OfficeMapData;
}

export interface MemberDto {
  userId: string;
  displayName: string;
  avatar: AvatarAppearance;
  role: OfficeRole;
  joinedAt: string;
}

export interface InviteDto {
  id: string;
  token: string;
  expiresAt: string;
  maxUses: number;
  uses: number;
  revoked: boolean;
  createdAt: string;
}

export interface InvitePreviewDto {
  officeName: string;
  invitedBy: string;
  expiresAt: string;
  valid: boolean;
}

export interface SaveMapResponse {
  mapVersion: number;
}
