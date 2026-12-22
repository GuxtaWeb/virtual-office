import {
  buildWalkGrid,
  createZoneLookup,
  findNearestTile,
  type OfficeMapData,
  type TilePos,
} from '@vo/shared';

/**
 * O tile livre mais perto fora da sala, seguindo o caminho a pé; `null` se não houver. Fora quer
 * dizer fora de qualquer sala privada: sair de uma não pode ser entrar em outra.
 */
export function tileOutsideRoom(map: OfficeMapData, zoneId: string, from: TilePos): TilePos | null {
  const zoneOf = createZoneLookup(map);
  return findNearestTile(buildWalkGrid(map), from, (tile) => {
    const zone = zoneOf(tile);
    return zone?.id !== zoneId && zone?.kind !== 'PRIVATE';
  });
}
