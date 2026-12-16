import { memo } from 'react';
import { getSubRoomAt, type InteriorLayout } from '../../services/sim/spatialWorld';
import {
  FloorDecorSvg,
  InteriorCounterTileSvg,
  InteriorFloorTileSvg,
  InteriorWallTileSvg,
  InteriorWindowTileSvg,
  resolveSubRoomFloorStyle,
} from './sprites';

interface StaticInteriorLayerProps {
  interior: InteriorLayout;
  roomHash: number;
  daylight: string;
  particleColor: string;
  tilePx: number;
}

const isStructuralWall = (tile: string | undefined): boolean =>
  tile === 'wall' || tile === 'window' || tile === 'window_broken';

/**
 * Memoized static SVG floorplan layer for multi-room Interiors.
 * Renders 4-neighbor auto-tiled walls, wooden counters, floorboard details, windows,
 * and subtle sub-room labels — only re-renders when the room or lighting phase changes,
 * never on player movement steps (60fps on desktop & mobile).
 */
export const StaticInteriorLayer = memo(function StaticInteriorLayer({
  interior,
  roomHash,
  daylight,
  tilePx,
}: StaticInteriorLayerProps) {
  const pal = interior.palette;
  const tiles = interior.tiles;

  return (
    <g>
      {tiles.map((row, y) =>
        row.map((tile, x) => {
          const fill =
            tile === 'wall'
              ? interior.wallColor
              : tile === 'counter'
                ? '#524336'
                : tile === 'door_exit'
                  ? '#1e3a5f'
                  : tile === 'window' || tile === 'window_broken'
                    ? '#1e293b'
                    : (x + y) % 2 === 0
                      ? pal.interiorFloor
                      : pal.interiorFloorAlt;

          const hasN = isStructuralWall(tiles[y - 1]?.[x]);
          const hasS = isStructuralWall(tiles[y + 1]?.[x]);
          const hasW = isStructuralWall(tiles[y]?.[x - 1]);
          const hasE = isStructuralWall(tiles[y]?.[x + 1]);
          const subRoom = tile === 'floor' || tile === 'counter' ? getSubRoomAt(interior, x, y) : undefined;
          const floorStyle = resolveSubRoomFloorStyle({
            explicitStyle: interior.floorStyle,
            wallStyle: interior.wallStyle,
            subRoomName: subRoom?.name,
            roomTitle: interior.title,
          });

          return (
            <g key={`in-${x}-${y}`} transform={`translate(${x * tilePx}, ${y * tilePx})`}>
              {tile === 'wall' ? (
                <InteriorWallTileSvg
                  wallStyle={interior.wallStyle}
                  wallColor={interior.wallColor}
                  accent={interior.wallAccentColor}
                  seed={roomHash + x * 17 + y * 31}
                  hasN={hasN}
                  hasS={hasS}
                  hasE={hasE}
                  hasW={hasW}
                />
              ) : tile === 'window' || tile === 'window_broken' ? (
                <InteriorWindowTileSvg
                  wallColor={interior.wallColor}
                  accent={interior.wallAccentColor}
                  daylight={daylight}
                  broken={tile === 'window_broken'}
                />
              ) : tile === 'counter' ? (
                <>
                  <InteriorFloorTileSvg
                    floorStyle={floorStyle}
                    baseColor={pal.interiorFloor}
                    altColor={pal.interiorFloorAlt}
                    seed={roomHash + x * 11 + y * 23}
                  />
                  <InteriorCounterTileSvg accent={interior.wallAccentColor} />
                </>
              ) : tile === 'floor' ? (
                <InteriorFloorTileSvg
                  floorStyle={floorStyle}
                  baseColor={pal.interiorFloor}
                  altColor={pal.interiorFloorAlt}
                  seed={roomHash + x * 11 + y * 23}
                  ambientProps={interior.ambientProps}
                  ambientColor={interior.ambientColor}
                  wallN={hasN}
                  wallS={hasS}
                  wallW={hasW}
                  wallE={hasE}
                />
              ) : (
                <rect
                  width={tilePx}
                  height={tilePx}
                  fill={fill}
                  stroke="rgba(255,255,255,0.03)"
                  strokeWidth="0.6"
                />
              )}
              {tile === 'floor' && (
                <FloorDecorSvg seed={roomHash + x * 13 + y * 29} accent={interior.wallAccentColor} />
              )}
            </g>
          );
        })
      )}

      {/* Subtle architectural sub-room watermarks so multi-room floorplans read effortlessly */}
      {interior.subRooms.length > 1 &&
        interior.subRooms.map((room) => (
          <text
            key={room.id}
            x={(room.x + room.w / 2) * tilePx}
            y={(room.y + room.h / 2) * tilePx + 3}
            textAnchor="middle"
            fontSize="8.5"
            fontWeight="700"
            fontFamily="monospace"
            letterSpacing="0.8"
            fill="rgba(255,255,255,0.16)"
            pointerEvents="none"
          >
            {room.name.toUpperCase()}
          </text>
        ))}
    </g>
  );
});
