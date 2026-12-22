import { Inject, Injectable } from '@nestjs/common';
import type { MediaRoom, MediaTokenInput, MediaTokenResponse } from '@vo/shared';
import { AccessToken, TrackSource } from 'livekit-server-sdk';
import { OfficeAccessService } from '../../common/access/office-access.service.js';
import { AppException } from '../../common/errors/app-exception.js';
import { OfficeMapService } from '../../common/maps/office-map.service.js';
import { ENV, type Env } from '../../config/env.js';
import { PresenceReader } from '../realtime/presence.reader.js';
import { RoomEpochs } from './room-epochs.js';
import { liveKitRoomName } from './room-names.js';

/** Só para entrar: depois disso, o LiveKit renova o token sozinho e quem tira é a guarda. */
const TOKEN_TTL_S = 60;

const OPEN_SOURCES = [TrackSource.MICROPHONE, TrackSource.CAMERA];
const ZONE_SOURCES = [...OPEN_SOURCES, TrackSource.SCREEN_SHARE, TrackSource.SCREEN_SHARE_AUDIO];

/** Tokens do LiveKit (docs/API.md §2, "Mídia"): só entra na sala quem está no lugar dela agora. */
@Injectable()
export class MediaService {
  constructor(
    @Inject(ENV) private readonly env: Env,
    private readonly access: OfficeAccessService,
    private readonly maps: OfficeMapService,
    private readonly presence: PresenceReader,
    private readonly epochs: RoomEpochs,
  ) {}

  async issueToken(
    userId: string,
    { officeId, room }: MediaTokenInput,
  ): Promise<MediaTokenResponse> {
    await this.access.requireRole(officeId, userId);
    await this.requirePlace(officeId, userId, room);

    const epoch = await this.epochs.current(officeId, room);
    const roomName = liveKitRoomName(this.env.LIVEKIT_ROOM_PREFIX, { officeId, room, epoch });
    return {
      url: this.env.LIVEKIT_URL,
      token: await this.signToken(userId, roomName, room),
      roomName,
    };
  }

  private async requirePlace(officeId: string, userId: string, room: MediaRoom): Promise<void> {
    if (room.type === 'open') {
      if (!(await this.presence.getPlayer(officeId, userId))) {
        throw new AppException('NOT_IN_OFFICE');
      }
      return;
    }
    const { map } = await this.maps.getCurrent(officeId);
    const zone = map.zones.find((candidate) => candidate.id === room.zoneId);
    if (!zone) throw new AppException('NOT_IN_ZONE');
    if (zone.kind !== 'PRIVATE') {
      throw new AppException('FORBIDDEN', 'Só as salas privadas têm voz e vídeo próprios.');
    }
    if ((await this.presence.getCurrentZoneId(officeId, userId)) !== room.zoneId) {
      throw new AppException('NOT_IN_ZONE');
    }
  }

  private signToken(userId: string, roomName: string, room: MediaRoom): Promise<string> {
    const token = new AccessToken(this.env.LIVEKIT_API_KEY, this.env.LIVEKIT_API_SECRET, {
      identity: userId,
      ttl: TOKEN_TTL_S,
    });
    token.addGrant({
      roomJoin: true,
      room: roomName,
      canPublish: true,
      canSubscribe: true,
      canPublishData: false,
      canPublishSources: room.type === 'open' ? OPEN_SOURCES : ZONE_SOURCES,
    });
    return token.toJwt();
  }
}
