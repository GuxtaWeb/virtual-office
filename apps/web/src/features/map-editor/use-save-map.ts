import {
  officeMapSchema,
  type OfficeDetailDto,
  type OfficeMapData,
  type SaveMapInput,
  type SaveMapResponse,
} from '@vo/shared';
import { useState } from 'react';
import { api, ApiError } from '@/lib/api';
import { describeError } from '@/lib/validation';
import { sameMap } from './editor-state';

export interface MapVersion {
  map: OfficeMapData;
  version: number;
}

export type SaveState =
  | { status: 'idle' | 'saving' }
  | { status: 'error'; message: string }
  /** Alguém salvou antes: `theirs` é a versão que está valendo. */
  | { status: 'conflict'; theirs: MapVersion };

const IDLE: SaveState = { status: 'idle' };
const ERRORS = {
  FORBIDDEN: 'Você não pode mais editar o mapa deste escritório.',
  NOT_FOUND: 'Você não faz mais parte deste escritório.',
};

/** Salva o mapa com `PUT /offices/:id/map` e separa o conflito dos outros erros. */
export function useSaveMap(officeId: string, onSaved: (saved: MapVersion) => void) {
  const [state, setState] = useState<SaveState>(IDLE);

  async function save(map: OfficeMapData, baseVersion: number): Promise<void> {
    // As mesmas regras do servidor, para avisar antes. O editor só faz mapas válidos: se algo
    // aparecer aqui, é um mapa antigo ou um defeito, e a mensagem diz qual.
    const checked = officeMapSchema.safeParse(map);
    if (!checked.success) {
      const reason = checked.error.issues[0]?.message ?? 'mapa inválido';
      setState({ status: 'error', message: `O mapa tem um problema: ${reason}.` });
      return;
    }
    setState({ status: 'saving' });
    try {
      const body: SaveMapInput = { baseVersion, map };
      const path = `/offices/${encodeURIComponent(officeId)}`;
      const outcome = await api<SaveMapResponse>(`${path}/map`, { method: 'PUT', body }).then(
        ({ mapVersion }) => ({ map, version: mapVersion }),
        async (error: unknown) => {
          if (!(error instanceof ApiError) || error.code !== 'CONFLICT') throw error;
          const current = await api<OfficeDetailDto>(path);
          return { map: current.map, version: current.mapVersion };
        },
      );
      // O mapa que está valendo é igual ao meu: foi um envio anterior cuja resposta se perdeu.
      if (outcome.map === map || sameMap(outcome.map, map)) {
        onSaved({ map, version: outcome.version });
        setState(IDLE);
      } else setState({ status: 'conflict', theirs: outcome });
    } catch (error) {
      setState({ status: 'error', message: describeError(error, ERRORS) });
    }
  }

  return { state, save, reset: () => setState(IDLE) };
}
