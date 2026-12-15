import { memo } from 'react';
import type { InteriorLayout } from '../../services/sim/spatialWorld';
import {
  FloorDecorSvg,
  InteriorCounterTileSvg,
  InteriorWallTileSvg,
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
  particleColor,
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

          const hasN = tile === 'wall' ? isStructuralWall(tiles[y - 1]?.[x]) : false;
          const hasS = tile === 'wall' ? isStructuralWall(tiles[y + 1]?.[x]) : false;
          const hasW = tile === 'wall' ? isStructuralWall(tiles[y]?.[x - 1]) : false;
          const hasE = tile === 'wall' ? isStructuralWall(tiles[y]?.[x + 1]) : false;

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
              ) : tile === 'counter' ? (
                <>
                  <rect width={tilePx} height={tilePx} fill={pal.interiorFloor} />
                  <InteriorCounterTileSvg accent={interior.wallAccentColor} />
                </>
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
              {(tile === 'window' || tile === 'window_broken') && (
                <rect
                  x="6"
                  y="13"
                  width={tilePx - 12}
                  height="6"
                  rx="1.5"
                  fill={
                    tile === 'window_broken'
                      ? '#f43f5e'
                      : daylight === 'night'
                        ? '#1d4ed8'
                        : daylight === 'dusk' || daylight === 'dawn'
                          ? '#f59e0b'
                          : particleColor
                  }
                  className="cr-flicker"
                />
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
