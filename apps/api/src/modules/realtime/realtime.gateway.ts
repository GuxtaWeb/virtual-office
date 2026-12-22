import {
  ConnectedSocket,
  MessageBody,
  SubscribeMessage,
  WebSocketGateway,
  type OnGatewayDisconnect,
  type OnGatewayInit,
} from '@nestjs/websockets';
import { clientEventSchemas, type Ack, type MoveState, type OfficeSnapshot } from '@vo/shared';
import { toAck } from '../../common/realtime/ack.js';
import type { TypedServer, TypedSocket } from '../../common/realtime/realtime-emitter.service.js';
import { parseOrThrow } from '../../common/validation/zod.js';
import { RealtimeService } from './realtime.service.js';

/**
 * Eventos cliente → servidor do tempo real (docs/EVENTS.md §3.1), na porta e no path padrão do
 * Socket.IO (o `AppIoAdapter` autentica o handshake). Cada handler valida o payload com
 * `clientEventSchemas` e responde `Ack<T>` pelo `toAck`; as regras ficam no `RealtimeService`.
 */
@WebSocketGateway()
export class RealtimeGateway
  implements OnGatewayInit<TypedServer>, OnGatewayDisconnect<TypedSocket>
{
  constructor(private readonly realtime: RealtimeService) {}

  afterInit(server: TypedServer): void {
    this.realtime.attachServer(server);
  }

  handleDisconnect(socket: TypedSocket): Promise<void> {
    return this.realtime.handleDisconnect(socket);
  }

  @SubscribeMessage('office:join')
  join(
    @ConnectedSocket() socket: TypedSocket,
    @MessageBody() payload: unknown,
  ): Promise<Ack<OfficeSnapshot>> {
    return toAck(() =>
      this.realtime.join(socket, parseOrThrow(clientEventSchemas['office:join'], payload)),
    );
  }

  @SubscribeMessage('office:leave')
  leave(
    @ConnectedSocket() socket: TypedSocket,
    @MessageBody() payload: unknown,
  ): Promise<Ack<null>> {
    return toAck(() => {
      parseOrThrow(clientEventSchemas['office:leave'], payload);
      return this.realtime.leave(socket);
    });
  }

  @SubscribeMessage('player:move')
  move(
    @ConnectedSocket() socket: TypedSocket,
    @MessageBody() payload: unknown,
  ): Promise<Ack<{ move: MoveState }>> {
    return toAck(() =>
      this.realtime.move(socket, parseOrThrow(clientEventSchemas['player:move'], payload)),
    );
  }

  @SubscribeMessage('zone:lock')
  zoneLock(
    @ConnectedSocket() socket: TypedSocket,
    @MessageBody() payload: unknown,
  ): Promise<Ack<{ zoneId: string; locked: boolean }>> {
    return toAck(() =>
      this.realtime.setZoneLock(socket, parseOrThrow(clientEventSchemas['zone:lock'], payload)),
    );
  }

  @SubscribeMessage('media:state')
  mediaState(
    @ConnectedSocket() socket: TypedSocket,
    @MessageBody() payload: unknown,
  ): Promise<Ack<null>> {
    return toAck(() =>
      this.realtime.setMediaState(socket, parseOrThrow(clientEventSchemas['media:state'], payload)),
    );
  }
}
