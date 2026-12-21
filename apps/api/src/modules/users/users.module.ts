import { Module } from '@nestjs/common';
import { UsersController } from './users.controller.js';
import { UsersService } from './users.service.js';

/**
 * Fase 2 · agente Backend (F2-BE-02): `GET/PATCH /me` e `PUT /me/avatar`
 * (publica `user.profile-updated` no `DomainEvents`). Já está no `AppModule`.
 * `UsersService.toDto(user)` é estático: quem precisa do `UserDto` não precisa injetar nada.
 */
@Module({
  controllers: [UsersController],
  providers: [UsersService],
  exports: [UsersService],
})
export class UsersModule {}
