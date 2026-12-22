import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { DEFAULT_AVATAR, type OfficeRole } from '@vo/shared';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { AppModule } from '../../app.module.js';
import { configureApp } from '../../app.setup.js';
import { TokenService } from '../../common/auth/token.service.js';
import { DomainEvents } from '../../common/events/domain-events.js';
import { PrismaService } from '../../infra/prisma/prisma.service.js';
import { loadIntegrationEnv } from '../../testing/integration-env.js';

export interface TestPerson {
  id: string;
  email: string;
  displayName: string;
}

/**
 * Apoio dos testes de integração da Administração e dos convites: a API inteira contra o banco de
 * teste, pessoas e escritórios criados direto no banco (sem o custo do argon2) e os eventos de
 * domínio publicados. `close()` apaga tudo o que foi criado.
 */
export class AdminTestApp {
  readonly events: { name: string; payload: unknown }[] = [];
  private readonly userIds: string[] = [];
  private readonly officeIds: string[] = [];

  private constructor(
    readonly app: NestExpressApplication,
    readonly prisma: PrismaService,
  ) {
    const domainEvents = app.get(DomainEvents);
    for (const name of ['office.member-removed', 'office.member-updated'] as const) {
      domainEvents.on(name, (payload) => {
        this.events.push({ name, payload });
      });
    }
  }

  static async start(): Promise<AdminTestApp> {
    const env = loadIntegrationEnv();
    const app = await NestFactory.create<NestExpressApplication>(AppModule.forRoot(env), {
      logger: ['error'],
    });
    configureApp(app, env);
    await app.init();
    return new AdminTestApp(app, app.get(PrismaService));
  }

  async close(): Promise<void> {
    await this.prisma.office.deleteMany({ where: { id: { in: this.officeIds } } });
    await this.prisma.user.deleteMany({ where: { id: { in: this.userIds } } });
    await this.app.close();
  }

  async person(displayName: string): Promise<TestPerson> {
    const user = await this.prisma.user.create({
      data: {
        email: `ad-${randomUUID()}@teste.local`,
        passwordHash: 'sem-senha',
        displayName,
        avatar: { ...DEFAULT_AVATAR },
      },
      select: { id: true, email: true, displayName: true },
    });
    this.userIds.push(user.id);
    return user;
  }

  /** Escritório com estes membros, que entraram nesta ordem. Sem mapa: estas rotas não o leem. */
  async office(name: string, members: readonly [TestPerson, OfficeRole][]): Promise<string> {
    const start = Date.now() - 60_000;
    const office = await this.prisma.office.create({
      data: {
        name,
        members: {
          create: members.map(([person, role], index) => ({
            userId: person.id,
            role,
            joinedAt: new Date(start + index * 1000),
          })),
        },
      },
      select: { id: true },
    });
    this.officeIds.push(office.id);
    return office.id;
  }

  async roleOf(officeId: string, person: TestPerson): Promise<OfficeRole | null> {
    const member = await this.prisma.officeMember.findUnique({
      where: { officeId_userId: { officeId, userId: person.id } },
    });
    return member?.role ?? null;
  }

  /** Requisição à API como `person` (ou sem login). */
  call(
    person: TestPerson | null,
    method: 'get' | 'post' | 'patch' | 'delete',
    path: string,
    body?: object,
  ): request.Test {
    let req = request(this.app.getHttpServer())[method](`/api${path}`);
    if (person) {
      const token = this.app
        .get(TokenService)
        .signAccessToken({ userId: person.id, email: person.email });
      req = req.set('Authorization', `Bearer ${token}`);
    }
    return body ? req.send(body) : req;
  }
}
