/**
 * The Old City of Jerusalem: the Dome of the Rock on the Temple Mount (Haram al-Sharif) and the
 * Ottoman city walls of Suleiman the Magnificent (1537-1541) with their towers and gates.
 *
 *   Dome of the Rock (691-692): the octagon (OpenStreetMap outline, 50.2 m across the flats, sides
 *   of 20-21.5 m), the outer walls 11 m high, marble below and blue tiles above with five arched
 *   windows a side, the four porches, the drum with its sixteen windows (24.4 m, OpenStreetMap),
 *   the gilded dome to 34 m and its crescent finial.
 *
 *   The walls: the line of the OpenStreetMap Old City boundary (which follows the outer face of
 *   the walls, 4.2 km here; the published length is 4 018 m), 3 m thick and 12 m high with their
 *   merlons, standing on the elevation data sampled every 10 m (baked below, relative to the Dome
 *   platform); the 34 towers where the OpenStreetMap line steps out; the gates: Jaffa, New,
 *   Damascus, Herod's, Lions', the sealed Golden Gate with its two domes, Dung and Zion.
 *
 * Model frame: origin on the Dome platform at the centre of the octagon, +Z along 350.2 degrees
 * (the octagon's north face looks that way), +X to the left (260.2 degrees, west).
 */
import { Model } from '../../lib/model';
import { ellipsoid, extrude, tube } from '../../lib/primitives';
import { Soup } from '../../lib/soup';
import type { V3 } from '../../lib/vec';
import { addTo, archOutline, around, domeProfile, mergeInto, ngon, paintedRevolve, plain, wallSlab, type XZ } from '../domes';
import type { CollisionShape, LandmarkDefinition, LandmarkExclusion, LandmarkTerrainZone, PublishedDimension } from '../types';

const PALETTE = {
  stone: { color: '#d8c7a0', metallic: 0, roughness: 0.85 },
  stoneShade: { color: '#b9a682', metallic: 0, roughness: 0.9 },
  marble: { color: '#e7e3d8', metallic: 0, roughness: 0.6 },
  tile: { color: '#2f5f9f', metallic: 0, roughness: 0.45 },
  tileLight: { color: '#86a9d4', metallic: 0, roughness: 0.45 },
  window: { color: '#1b2638', metallic: 0, roughness: 0.6 },
  gold: { color: '#d8ab3e', metallic: 0.9, roughness: 0.28 },
  lead: { color: '#8c8f93', metallic: 0.3, roughness: 0.6 },
  dark: { color: '#2a241c', metallic: 0, roughness: 0.9 },
};
type Mat = keyof typeof PALETTE;
type Soups = Map<string, Soup>;

const WIKI_DOME = 'https://en.wikipedia.org/wiki/Dome_of_the_Rock';
const BRITANNICA_DOME = 'https://www.britannica.com/topic/Dome-of-the-Rock';
const WIKI_WALLS = 'https://en.wikipedia.org/wiki/Walls_of_Jerusalem';
const OSM = 'https://www.openstreetmap.org/#map=16/31.7775/35.2318';

/** Ground of the Dome platform, m above sea level (elevation data at the Dome, levelled). */
const PLATFORM_MSL = 747;

/** Wall line every <= 10 m (model x, z) and the ground there relative to the Dome platform (m): x, z, g, x, z, g, ... */
const WALL: readonly number[] = [733, -43.3, 29.6, 738, -48.8, 29.1, 743.1, -54.3, 28.4, 736.6, -61.4, 28.5, 730.1, -68.4, 28.7, 732.9, -77.1, 28.1, 735.8, -85.9, 27.4, 738.6, -94.6, 26.3, 741.5, -103.4, 25.5, 744.3, -112.1, 25.2, 749.3, -111, 24.3, 754.3, -109.9, 23.5, 756.7, -119.1, 22.9, 759.2, -128.2, 21.6, 761.6, -137.4, 20.5, 754.6, -141.8, 22.4, 747.7, -146.3, 24.3, 740.7, -150.7, 25.9, 743.1, -159.7, 24.4, 745.4, -168.7, 22.7, 747.8, -177.7, 21.2, 750.2, -186.7, 20, 752.5, -195.7, 19.3, 754.9, -204.7, 18.8, 757.3, -213.7, 18.7, 759.6, -222.7, 19.4, 762, -231.7, 20.1, 764.4, -240.7, 20.5, 766.7, -249.7, 20.8, 769.1, -258.7, 21.3, 777.7, -257.2, 19.7, 778.2, -266.9, 20.6, 778.6, -276.6, 21.4, 779.1, -286.2, 21.7, 779.6, -295.9, 21.5, 780, -305.6, 21.1, 780.5, -315.2, 21, 781, -324.9, 21.2, 781.4, -334.6, 20.9, 781.9, -344.3, 20.5, 782.4, -353.9, 20.7, 782.8, -363.6, 21.2, 783.3, -373.3, 21.8, 790.3, -372.1, 20.1, 791.5, -379.6, 20.1, 792.8, -387, 20.1, 786.8, -388, 21.7, 789.7, -397.6, 21.1, 792.6, -407.1, 20.9, 795.5, -416.7, 21.2, 798.4, -426.2, 21.1, 801.3, -435.8, 21, 791.7, -437.6, 22.3, 782, -439.3, 23.5, 772.4, -441.1, 24.6, 762.7, -442.8, 25.5, 753.1, -444.6, 26, 743.4, -446.4, 26, 733.8, -448.1, 26.3, 724.1, -449.9, 26.8, 714.5, -451.6, 27.1, 704.8, -453.4, 27, 695.2, -455.1, 26.5, 685.5, -456.9, 25.5, 675.9, -458.7, 24.3, 666.2, -460.4, 23.9, 656.6, -462.2, 23.9, 646.9, -463.9, 24, 637.3, -465.7, 24.2, 630.3, -469.8, 24.5, 623.2, -474, 24.6, 616.2, -478.1, 24.4, 606.4, -478.5, 24.2, 596.6, -478.9, 23.9, 586.7, -479.3, 23.9, 576.9, -479.7, 24, 567.1, -480.1, 24, 557.3, -480.6, 23.2, 547.5, -481, 21.5, 537.6, -481.4, 19.7, 527.8, -481.8, 18.1, 518, -482.2, 16.5, 510, -479, 15.1, 502.1, -475.7, 13.6, 494.1, -472.5, 12, 484.5, -472, 9.5, 474.9, -471.5, 7, 465.4, -471, 4.6, 455.8, -470.5, 2.4, 446.2, -470, 0.7, 446.3, -461.2, 2.2, 436.4, -460.5, 1.2, 426.6, -459.8, 0.1, 416.7, -459, -1.4, 406.9, -458.3, -3.3, 397, -457.6, -5, 387.1, -456.8, -6.2, 377.3, -456.1, -7.5, 367.4, -455.4, -9.2, 363.7, -460.6, -11.4, 359, -457.3, -11.4, 354.3, -454, -11.4, 352.9, -445.3, -9.2, 351.5, -436.6, -7.2, 350.1, -428, -5.1, 348.7, -419.3, -2.9, 347.3, -410.6, -0.9, 342.5, -404.8, -0.9, 337.7, -398.9, -0.9, 332.9, -393.1, -0.9, 324, -390.8, -2.6, 315.2, -388.5, -4.6, 306.4, -386.1, -6, 297.5, -383.8, -6.9, 288.6, -381.5, -7.8, 279.8, -379.1, -9, 271, -376.8, -10.6, 262.1, -374.5, -12.1, 255.7, -367, -12.3, 249.4, -359.4, -12.2, 243, -351.9, -11.6, 236.6, -344.4, -10.7, 230.3, -336.8, -10.4, 223.9, -329.3, -10.4, 214.3, -329.4, -13.9, 204.6, -329.5, -16.7, 195, -329.7, -18.9, 185.4, -329.8, -20.6, 175.7, -329.9, -22.1, 166.1, -330, -23.5, 156.4, -330.2, -25, 146.8, -330.3, -26.5, 137.2, -330.4, -27.9, 127.5, -330.5, -29.2, 117.9, -330.6, -30.2, 108.3, -330.8, -30.6, 98.6, -330.9, -30.4, 89, -331, -30.3, 79.4, -331.1, -30.6, 69.7, -331.3, -31, 60.1, -331.4, -31.3, 50.4, -331.5, -32.4, 40.8, -331.6, -33.8, 31.2, -331.8, -34.9, 21.5, -331.9, -35.6, 11.9, -332, -36.2, 11.7, -323.4, -34.7, 11.6, -314.8, -32.7, 11.4, -306.2, -30.5, 11.3, -297.5, -28, 11.1, -288.9, -25.9, 11, -280.3, -23.9, 10.8, -271.7, -21.9, 1.9, -267.9, -20.6, -7, -264, -19.2, -6.5, -254.7, -16.8, -6.1, -245.3, -14.7, -16, -245.4, -15.3, -25.9, -245.6, -16.3, -35.8, -245.7, -17.2, -45.7, -245.9, -17.5, -55.6, -246, -17.5, -65.5, -246.1, -18.7, -75.4, -246.3, -20.7, -85.3, -246.4, -22.4, -95.1, -246.6, -23.9, -105, -246.7, -25.5, -114.9, -246.9, -27.4, -124.8, -247, -29.6, -134.7, -247.1, -31.6, -144.6, -247.3, -33.5, -154.5, -247.4, -34.8, -164.4, -247.6, -35.4, -174.3, -247.7, -36.4, -175, -237.8, -33.8, -175.6, -227.9, -31, -176.3, -218, -27.7, -177, -208.1, -24.3, -177.6, -198.2, -21.3, -178.3, -188.3, -18.9, -179, -178.4, -17.6, -179.7, -168.5, -17.4, -180.3, -158.6, -17.6, -181, -148.8, -17.6, -181.7, -138.9, -17.1, -182.3, -129, -16.4, -183, -119.1, -15.7, -183.7, -109.2, -14.8, -184.3, -99.3, -13.8, -185, -89.4, -13.3, -185.7, -79.5, -13.2, -186.3, -69.6, -13.4, -187, -59.7, -13.9, -187.7, -49.8, -14.3, -188.4, -39.9, -14.6, -189, -30, -14.6, -189.7, -20.1, -14.2, -190.4, -10.2, -13.8, -191, -0.3, -13.5, -191.7, 9.6, -13.3, -192.4, 19.5, -13.4, -193, 29.3, -13.6, -193.7, 39.2, -13.3, -194.4, 49.1, -12.7, -195, 59, -12.2, -195.7, 68.9, -12.6, -196.4, 78.8, -13.7, -197, 88.7, -14.4, -197.7, 98.6, -14.6, -198.4, 108.5, -14.7, -199.1, 118.4, -14.1, -199.7, 128.3, -13, -200.4, 138.2, -12.7, -201.1, 148.1, -12.9, -201.7, 158, -12.8, -202.4, 167.9, -13.1, -203.1, 177.8, -13.6, -203.7, 187.7, -13.8, -204.4, 197.6, -13.9, -205.1, 207.4, -14.1, -205.7, 217.3, -13.9, -206.4, 227.2, -13.2, -207.1, 237.1, -12.5, -207.8, 247, -11.8, -208.4, 256.9, -11, -209.1, 266.8, -10.4, -209.8, 276.7, -9.7, -210.4, 286.6, -8.8, -211.1, 296.5, -7.4, -212.7, 306, -5.8, -214.2, 315.5, -4.6, -215.8, 324.9, -3.8, -217.4, 334.4, -3.1, -219, 343.9, -2, -220.6, 353.4, -0.8, -222.1, 362.9, 0.2, -223.7, 372.4, 1.1, -225.3, 381.8, 2, -226.8, 391.3, 2.7, -228.4, 400.8, 3.3, -230, 410.3, 4.3, -231.6, 419.8, 5.4, -233.2, 429.2, 6, -234.7, 438.7, 6.2, -236.3, 448.2, 6.4, -231.2, 448.5, 6.6, -231.5, 458.1, 7, -231.8, 467.7, 6.9, -232.1, 477.3, 6.5, -232.5, 486.9, 6.2, -232.8, 496.5, 6.4, -233.1, 506.1, 6.5, -233.4, 515.7, 6.6, -233.7, 525.2, 7.1, -234, 534.8, 7.4, -234.3, 544.4, 7, -234.6, 554, 6.6, -235, 563.6, 6.6, -235.3, 573.2, 6.7, -235.6, 582.8, 6.8, -235.9, 592.4, 6.9, -244.6, 592, 5.5, -244.8, 597.6, 5.5, -245, 603.2, 5.5, -235, 602.5, 7.1, -225.1, 601.9, 7.8, -215.1, 601.2, 8.3, -205.1, 600.5, 9.4, -195.1, 599.9, 10.9, -185.2, 599.2, 11.8, -175.2, 598.5, 11.6, -165.2, 597.9, 10.8, -155.3, 597.2, 9.9, -145.3, 596.6, 9.3, -135.3, 595.9, 9.3, -125.4, 595.2, 9.6, -115.4, 594.6, 10, -105.4, 593.9, 10.2, -95.4, 593.2, 10.2, -85.5, 592.6, 9.9, -75.5, 591.9, 9.7, -71.1, 589, 9.5, -66.7, 586.2, 9.3, -67.6, 581, 9, -68.5, 575.7, 8.7, -59.7, 577.2, 8.6, -50.8, 578.8, 8.6, -42, 580.3, 8.7, -32.6, 579.1, 8.6, -23.2, 578, 8.8, -13.8, 576.8, 9.2, -4.4, 575.7, 9.8, 4.9, 574.5, 10.8, 14.3, 573.3, 12, 23.7, 572.2, 13.4, 33.1, 571, 14.7, 42.5, 569.9, 15.9, 51.9, 568.7, 17.3, 61.3, 567.6, 18.6, 70.7, 566.4, 19.3, 80, 565.2, 19.5, 89.4, 564.1, 19.7, 98.8, 562.9, 19.9, 108.2, 561.8, 19.9, 117.6, 560.6, 20.1, 123.8, 563.2, 20, 130.1, 565.9, 20, 131.7, 556.9, 20.5, 140.1, 556.6, 20.7, 148.5, 556.3, 20.8, 156.9, 556, 20.5, 165.3, 555.7, 20.2, 173.7, 555.4, 20.7, 175.9, 547.3, 21.8, 178.1, 539.2, 23, 187.6, 539.1, 24.3, 197, 539.1, 25.7, 206.5, 539, 26.9, 215.4, 542.3, 27.1, 224.2, 545.7, 26.7, 233.1, 549, 26.2, 242, 552.3, 25.5, 250.8, 555.7, 24.5, 259.7, 559, 23.1, 269.3, 557.2, 22.6, 278.9, 555.5, 21.8, 288.5, 553.7, 20.7, 295.1, 549.7, 19.9, 301.8, 545.7, 19, 308.4, 541.7, 18, 315, 537.7, 17.3, 312.2, 532.7, 17.8, 320.4, 530.2, 17.1, 328.5, 527.6, 16.4, 336.7, 525.1, 15.5, 333, 516.8, 15.6, 338, 511.8, 14.8, 343, 506.9, 14.1, 348, 501.9, 13.4, 355.7, 497.2, 12.6, 363.3, 492.6, 12, 371, 487.9, 11.2, 375.4, 495.3, 11.2, 381.8, 489.8, 10.4, 388.1, 484.2, 9.6, 394.5, 478.7, 9.1, 400.9, 473.1, 8.9, 404.1, 478.2, 8.9, 409.3, 475, 8.9, 414.5, 471.8, 9, 410.1, 464.4, 9, 418.1, 459.5, 9.5, 426, 454.5, 10.4, 433.9, 449.6, 11.4, 441.9, 444.7, 12.6, 445.4, 449.4, 12.4, 449, 454.2, 12.1, 457, 450.3, 12.8, 465.1, 446.4, 13.5, 473.1, 442.6, 14.1, 481.1, 438.7, 14.5, 475.8, 430.6, 15.3, 480.5, 424.2, 15.8, 485.2, 417.8, 16.5, 493.8, 412.9, 17.1, 502.4, 407.9, 17.6, 511, 403, 17.8, 519.6, 398.1, 18.5, 528.1, 393.2, 19.3, 536.7, 388.2, 19.5, 545.3, 383.3, 19.3, 553.9, 378.4, 19.2, 562.5, 373.5, 19.4, 571.1, 368.5, 20.1, 579.7, 363.6, 21, 588.3, 358.7, 22, 596.9, 353.7, 22.7, 605.4, 348.8, 24, 614, 343.9, 25.9, 622.6, 339, 27.2, 631.2, 334, 28, 639.8, 329.1, 29.2, 646.4, 323.6, 30.3, 653, 318.1, 31.3, 659.7, 312.5, 32.6, 666.3, 307, 33.9, 672.9, 301.5, 34.7, 677.3, 309, 34.6, 681.7, 316.5, 33.8, 686, 324.1, 32.6, 690.4, 331.6, 31.7, 694.8, 339.1, 31.5, 703.5, 334.8, 33.6, 712.2, 330.5, 35.5, 720.9, 326.2, 36.9, 729.5, 322, 37.9, 738.2, 317.7, 38.5, 746.9, 313.4, 38.9, 755.6, 309.1, 39.2, 759.3, 314.8, 38.6, 768.1, 311.1, 39.3, 776.8, 307.5, 40.5, 785.6, 303.8, 42.2, 794.4, 300.1, 43.4, 803.1, 296.5, 43.9, 811.9, 292.8, 44.3, 820.7, 289.1, 44.7, 829.4, 285.5, 44.7, 838.2, 281.8, 44.4, 840.2, 286.5, 44.6, 842.3, 291.2, 44.8, 850.1, 287.4, 44.5, 858, 283.6, 44.2, 853.8, 276, 43.7, 849.7, 268.4, 43.2, 845.5, 260.9, 43, 841.4, 253.3, 42.9, 837.2, 245.7, 42.9, 843.7, 239.8, 43, 850.2, 233.8, 43, 856.7, 227.9, 43, 863.2, 221.9, 42.7, 869.7, 216, 42, 876.2, 210.1, 41.1, 882.7, 204.1, 39.9, 889.2, 198.2, 38.6, 883, 191.2, 39, 876.7, 184.3, 38.7, 876.9, 175.3, 36.7, 877.1, 166.2, 34.5, 877.3, 157.2, 32.5, 871.6, 149.3, 32, 865.8, 141.4, 32, 860.1, 133.6, 32.1, 854.4, 125.7, 32.5, 848.7, 117.8, 33.2, 842.9, 109.9, 33.2, 837.2, 102, 33.2, 831.5, 94.1, 33.3, 825.8, 86.3, 33.1, 820, 78.4, 32.8, 814.3, 70.5, 32.4, 808.6, 62.6, 31.9, 802.9, 54.7, 31.6, 797.1, 46.8, 31.6, 791.4, 39, 31.1, 785.7, 31.1, 30.3, 780, 23.2, 29.7, 774.2, 15.3, 29.5, 768.5, 7.4, 29.5, 762.8, -0.5, 29.4, 757.1, -8.3, 29.3, 751.3, -16.2, 29.5, 745.6, -24.1, 29.8, 753.8, -29.4, 28.5, 751.2, -33.7, 28.7, 748.6, -38, 28.8, 740.9, -32.7, 29.8, 737, -38, 29.8];
/** First WALL point of each straight run of the simplified OpenStreetMap line. */
const RUNS: readonly number[] = [0, 2, 4, 9, 11, 14, 17, 29, 30, 42, 43, 45, 46, 51, 68, 71, 81, 84, 89, 90, 98, 99, 101, 106, 109, 117, 123, 145, 152, 154, 156, 173, 228, 244, 245, 260, 261, 263, 280, 282, 284, 287, 304, 306, 307, 312, 314, 317, 323, 326, 330, 331, 334, 335, 338, 341, 342, 346, 347, 349, 350, 354, 356, 360, 361, 363, 381, 386, 391, 398, 399, 408, 410, 412, 417, 425, 427, 430, 453, 454, 456, 457];
/** Towers (OpenStreetMap outline bumps): x, z, projection (m), ground; ... */
const TOWERS: readonly number[] = [746.2, -143.6, 3, 24.8, 755.2, -195.7, 3.4, 18.5, 779.6, -299, 3.9, 21.4, 795.3, -417.4, 3.2, 21.3, 529.8, -479.1, 2.6, 18.8, 505.8, -477.4, 3.3, 14.3, 357.5, -448.9, 4, -9.4, 336.8, -403.7, 3.7, -2.2, 1.1, -267.9, 4.4, -20.6, -198.3, 73, 2.4, -13.6, -206.1, 195.8, 1.8, -14.2, -220.4, 354.9, 4.4, -0.6, -226.9, 405.7, 2.3, 3.8, -230.1, 429, 3.6, 6, -236.6, 508.4, 3.7, 6.1, -218, 597.6, 4.1, 8, -182.7, 597.9, 2.7, 11.7, -119, 591.6, 3.7, 9.4, -76.3, 587.7, 4, 9.4, -41.9, 576.7, 3.5, 8.4, -24.8, 573.5, 4.6, 8.6, 57.7, 571.8, 3.9, 18, 118.3, 565.9, 4.6, 19.8, 244.1, 552.2, 3.6, 25.5, 294.3, 547, 2.7, 20.2, 327.8, 527.4, 2.6, 16.4, 349.8, 506.3, 4.4, 13.5, 385.3, 486, 3.5, 10, 462.7, 449.9, 2, 12.9, 487.5, 422.3, 4.5, 15.9, 585.6, 356.2, 3.5, 22, 616.6, 337.9, 4.1, 26.8, 637.4, 324.6, 4.9, 29.1, 877, 167.9, 3.8, 35];

const WALL_THICK = 3;
const WALL_TOP = 10.6;
const MERLON_H = 1.4;
const WALL_FOOT = -5;

function put(m: Soups, key: Mat, s: Soup): void {
  addTo(m, key, s);
}

interface WallPoint {
  x: number;
  z: number;
  g: number;
}

const POINTS: readonly WallPoint[] = Array.from({ length: WALL.length / 3 }, (_, i) => ({ x: WALL[3 * i], z: WALL[3 * i + 1], g: WALL[3 * i + 2] }));
const N = POINTS.length;
/** +1 when the line runs counter-clockwise in (x, z): the outward side is to the right of the direction of travel. */
const SENSE = Math.sign(POINTS.reduce((acc, p, i) => acc + p.x * POINTS[(i + 1) % N].z - POINTS[(i + 1) % N].x * p.z, 0));

function pt(i: number): WallPoint {
  return POINTS[((i % N) + N) % N];
}

/** Unit tangent and outward normal at wall point i. */
function frameAt(i: number): { t: XZ; n: XZ } {
  const a = pt(i - 1);
  const b = pt(i + 1);
  const l = Math.hypot(b.x - a.x, b.z - a.z);
  const t: XZ = [(b.x - a.x) / l, (b.z - a.z) / l];
  const n: XZ = SENSE > 0 ? [t[1], -t[0]] : [-t[1], t[0]];
  return { t, n };
}

function nearest(x: number, z: number): number {
  let best = 0;
  let dist = Infinity;
  POINTS.forEach((p, i) => {
    const d = Math.hypot(p.x - x, p.z - z);
    if (d < dist) {
      dist = d;
      best = i;
    }
  });
  return best;
}

/** A quad turned to face `want` (horizontal direction or up). */
function face(s: Soup, a: V3, b: V3, c: V3, d: V3, want: V3): void {
  const q = new Soup().quad(a, b, c, d).orientToward(want);
  s.append(q);
}

function walls(m: Soups): void {
  const s = new Soup();
  const top = new Soup();
  for (let i = 0; i < N; i++) {
    const p = pt(i);
    const q = pt(i + 1);
    const fp = frameAt(i);
    const fq = frameAt(i + 1);
    const h = WALL_THICK / 2;
    const o = (w: WallPoint, f: { n: XZ }, k: number, y: number): V3 => [w.x + f.n[0] * h * k, y, w.z + f.n[1] * h * k];
    const outward: V3 = [fp.n[0] + fq.n[0], 0, fp.n[1] + fq.n[1]];
    const inward: V3 = [-outward[0], 0, -outward[2]];
    face(s, o(p, fp, 1, p.g + WALL_FOOT), o(q, fq, 1, q.g + WALL_FOOT), o(q, fq, 1, q.g + WALL_TOP), o(p, fp, 1, p.g + WALL_TOP), outward);
    face(s, o(p, fp, -1, p.g + WALL_FOOT), o(q, fq, -1, q.g + WALL_FOOT), o(q, fq, -1, q.g + WALL_TOP), o(p, fp, -1, p.g + WALL_TOP), inward);
    face(top, o(p, fp, 1, p.g + WALL_TOP), o(q, fq, 1, q.g + WALL_TOP), o(q, fq, -1, q.g + WALL_TOP), o(p, fp, -1, p.g + WALL_TOP), [0, 1, 0]);
  }
  put(m, 'stone', s);
  put(m, 'stoneShade', top);
  // Merlons along the outer edge every 5 m.
  const merlons = new Soup();
  const outline: XZ[] = [
    [-1.0, 0],
    [1.0, 0],
    [1.0, MERLON_H],
    [-1.0, MERLON_H],
  ];
  let carry = 2.5;
  for (let i = 0; i < N; i++) {
    const p = pt(i);
    const q = pt(i + 1);
    const len = Math.hypot(q.x - p.x, q.z - p.z);
    const f = frameAt(i);
    while (carry < len) {
      const t = carry / len;
      const x = p.x + (q.x - p.x) * t + f.n[0] * (WALL_THICK / 2);
      const z = p.z + (q.z - p.z) * t + f.n[1] * (WALL_THICK / 2);
      const g = p.g + (q.g - p.g) * t;
      merlons.append(wallSlab([x, z], g + WALL_TOP - 0.05, f.n[0], f.n[1], outline, 0, 0.8));
      carry += 5;
    }
    carry -= len;
  }
  put(m, 'stone', merlons);
}

/** A block standing across the wall at point i: `along` wide, from `inner` behind to `outer` in front of the centre line. */
function block(i: number, along: number, inner: number, outer: number, y0: number, y1: number): { soup: Soup; corners: XZ[]; f: { t: XZ; n: XZ } } {
  const p = pt(i);
  const f = frameAt(i);
  const c = (u: number, w: number): XZ => [p.x + f.t[0] * u + f.n[0] * w, p.z + f.t[1] * u + f.n[1] * w];
  const corners = [c(-along / 2, -inner), c(along / 2, -inner), c(along / 2, outer), c(-along / 2, outer)];
  return { soup: extrude(corners, y0, y1), corners, f };
}

function boxShape(i: number, along: number, inner: number, outer: number, y0: number, y1: number): CollisionShape {
  const p = pt(i);
  const f = frameAt(i);
  const w = (outer - inner) / 2;
  return {
    kind: 'box',
    centre: [p.x + f.n[0] * w, (y0 + y1) / 2, p.z + f.n[1] * w],
    size: [along, y1 - y0, outer + inner],
    axes: [
      [f.t[0], 0, f.t[1]],
      [0, 1, 0],
      [crossZ(f.t)[0], 0, crossZ(f.t)[1]],
    ],
  };
}

/** z axis completing a right-handed frame with x = (tx, 0, tz) and y = up: x cross y. */
function crossZ(t: XZ): XZ {
  return [-t[1], t[0]];
}

/** Merlons on the front (outward) edge of a block top. */
function crest(m: Soups, i: number, along: number, outer: number, y: number, step = 2.6): void {
  const p = pt(i);
  const f = frameAt(i);
  const s = new Soup();
  const count = Math.max(2, Math.floor(along / step));
  for (let k = 0; k < count; k++) {
    const u = -along / 2 + (along / count) * (k + 0.5);
    s.append(
      wallSlab(
        [p.x + f.t[0] * u + f.n[0] * outer, p.z + f.t[1] * u + f.n[1] * outer],
        y - 0.05,
        f.n[0],
        f.n[1],
        [
          [-0.6, 0],
          [0.6, 0],
          [0.6, 1.1],
          [0, 1.6],
          [-0.6, 1.1],
        ],
        0,
        0.7,
      ),
    );
  }
  put(m, 'stone', s);
}

function towers(m: Soups, shapes: CollisionShape[]): void {
  for (let k = 0; k < TOWERS.length / 4; k++) {
    const [x, z, proj] = [TOWERS[4 * k], TOWERS[4 * k + 1], TOWERS[4 * k + 2]];
    const i = nearest(x, z);
    const g = pt(i).g;
    const outer = Math.max(2.5, proj + 1.5);
    const b = block(i, 8, 2.5, outer, g + WALL_FOOT, g + 13);
    put(m, 'stone', b.soup);
    crest(m, i, 8, outer, g + 13);
    shapes.push(boxShape(i, 8, 2.5, outer, g + WALL_FOOT, g + 14.5));
  }
}

interface Gate {
  name: string;
  x: number;
  z: number;
  width: number;
  inner: number;
  outer: number;
  height: number;
  arch: [number, number];
  sealed?: boolean;
  /** Two arches side by side (the Golden Gate). */
  double?: boolean;
  domes?: boolean;
  flankers?: boolean;
}

const GATES: readonly Gate[] = [
  { name: 'jaffa', x: 744.6, z: -33.5, width: 14, inner: 6, outer: 8, height: 15.5, arch: [4, 6.5] },
  { name: 'new', x: 825.0, z: 287.9, width: 8, inner: 2, outer: 2, height: 12.6, arch: [3.5, 6] },
  { name: 'damascus', x: 383.3, z: 477.5, width: 24, inner: 4, outer: 6, height: 17, arch: [5, 9], flankers: true },
  { name: 'herod', x: 57.4, z: 566.3, width: 12, inner: 3, outer: 5, height: 14, arch: [3.5, 6] },
  { name: 'lions', x: -205.1, z: 282.5, width: 12, inner: 3, outer: 3, height: 13, arch: [3.5, 6.5] },
  { name: 'golden', x: -192.4, z: 20.9, width: 22, inner: 9, outer: 7, height: 12, arch: [4.2, 7], sealed: true, double: true, domes: true },
  { name: 'dung', x: 164.7, z: -330.5, width: 10, inner: 2, outer: 2, height: 11.8, arch: [5, 5] },
  { name: 'zion', x: 625.5, z: -472.1, width: 14, inner: 3, outer: 3, height: 13.5, arch: [3, 6] },
];

function gates(m: Soups, shapes: CollisionShape[]): void {
  for (const gt of GATES) {
    const i = nearest(gt.x, gt.z);
    const p = pt(i);
    const g = p.g;
    const b = block(i, gt.width, gt.inner, gt.outer, g + WALL_FOOT, g + gt.height);
    put(m, 'stone', b.soup);
    crest(m, i, gt.width, gt.outer, g + gt.height, 2.2);
    shapes.push(boxShape(i, gt.width, gt.inner, gt.outer, g + WALL_FOOT, g + gt.height + 1.6));
    const { t, n } = b.f;
    const arches = gt.double ? [-gt.arch[0] * 0.65, gt.arch[0] * 0.65] : [0];
    for (const u of arches) {
      for (const side of [1, -1]) {
        const d = side > 0 ? gt.outer : gt.inner;
        const c: XZ = [p.x + t[0] * u + n[0] * side * d, p.z + t[1] * u + n[1] * side * d];
        put(m, gt.sealed ? 'stoneShade' : 'dark', wallSlab(c, g, n[0] * side, n[1] * side, archOutline(gt.arch[0], gt.arch[1], 0.2), 0.12));
        if (!gt.sealed || side > 0) put(m, 'stoneShade', wallSlab(c, g, n[0] * side, n[1] * side, archOutline(gt.arch[0] + 1.4, gt.arch[1] + 0.9, 0.2), 0.06));
      }
    }
    if (gt.flankers) {
      for (const u of [-gt.width / 2 + 2.2, gt.width / 2 - 2.2]) {
        const c: XZ = [p.x + t[0] * u + n[0] * (gt.outer + 0.8), p.z + t[1] * u + n[1] * (gt.outer + 0.8)];
        const q = (a: number, w: number): XZ => [c[0] + t[0] * a + n[0] * w, c[1] + t[1] * a + n[1] * w];
        put(m, 'stone', extrude([q(-2.2, -1.6), q(2.2, -1.6), q(2.2, 1.6), q(-2.2, 1.6)], g + WALL_FOOT, g + gt.height + 1.8));
      }
    }
    if (gt.domes) {
      for (const u of [-gt.width / 4, gt.width / 4]) {
        const c: XZ = [p.x + t[0] * u + n[0] * ((gt.outer - gt.inner) / 2), p.z + t[1] * u + n[1] * ((gt.outer - gt.inner) / 2)];
        mergeInto(m, paintedRevolve(c[0], c[1], domeProfile(g + gt.height, 4, 2.6, 5), 16, plain('lead')));
      }
    }
  }
}

/** Sloped collision boxes along the wall, split wherever the ground departs more than 2 m from a straight slope. */
function wallShapes(shapes: CollisionShape[]): void {
  const runs = RUNS.map((start, k) => [start, k + 1 < RUNS.length ? RUNS[k + 1] : N] as const);
  const chunk = (a: number, b: number): void => {
    const pa = pt(a);
    const pb = pt(b);
    let worst = 0;
    let at = -1;
    for (let k = a + 1; k < b; k++) {
      const lerp = pa.g + ((pb.g - pa.g) * (k - a)) / (b - a);
      const d = Math.abs(pt(k).g - lerp);
      if (d > worst) {
        worst = d;
        at = k;
      }
    }
    if (worst > 2 && at > a) {
      chunk(a, at);
      chunk(at, b);
      return;
    }
    const dx = pb.x - pa.x;
    const dz = pb.z - pa.z;
    const dg = pb.g - pa.g;
    const flat = Math.hypot(dx, dz);
    const len = Math.hypot(flat, dg);
    const ax: V3 = [dx / len, dg / len, dz / len];
    // y: up, made perpendicular to the slope; z = x cross y.
    const ay: V3 = [(-dx * dg) / (flat * len), flat / len, (-dz * dg) / (flat * len)];
    const az: V3 = [ax[1] * ay[2] - ax[2] * ay[1], ax[2] * ay[0] - ax[0] * ay[2], ax[0] * ay[1] - ax[1] * ay[0]];
    const mid = (WALL_FOOT + WALL_TOP + MERLON_H) / 2;
    shapes.push({
      kind: 'box',
      centre: [(pa.x + pb.x) / 2, (pa.g + pb.g) / 2 + mid, (pa.z + pb.z) / 2],
      size: [len + 1, WALL_TOP + MERLON_H - WALL_FOOT, WALL_THICK],
      axes: [ax, ay, az],
    });
  };
  for (const [a, b] of runs) chunk(a, b);
}

// ---------------------------------------------------------------- the Dome of the Rock

const APOTHEM = 25.1;
const CIRCUM = APOTHEM / Math.cos(Math.PI / 8);
const DRUM_R = 12.2;
const DOME_SPRING = 21;
const DOME_TOP = 34;

function octagon(r: number): [number, number][] {
  return ngon(0, 0, r, 8, 22.5);
}

function domeOfTheRock(wallsM: Soups, porchM: Soups, drumM: Soups, domeM: Soups, finialM: Soups, shapes: CollisionShape[]): void {
  put(wallsM, 'marble', extrude(octagon(CIRCUM), -3, 5.6));
  put(wallsM, 'tile', extrude(octagon(CIRCUM - 0.05), 5.6, 10.2));
  put(wallsM, 'tileLight', extrude(octagon(CIRCUM + 0.15), 10.2, 11));
  // Five arched windows in seven bays on each face, a marble panel line below them.
  for (let k = 0; k < 8; k++) {
    const deg = k * 45;
    const [nx, nz] = around(0, 0, 1, deg);
    const [cx, cz] = around(0, 0, APOTHEM, deg);
    const rx = nz;
    const rz = -nx;
    for (let b = -3; b <= 3; b++) {
      const u = b * 2.75;
      const p: XZ = [cx + rx * u, cz + rz * u];
      if (Math.abs(b) <= 2) put(wallsM, 'window', wallSlab(p, 6.4, nx, nz, archOutline(1.5, 3.1, 0.25), 0.1));
      else put(wallsM, 'tileLight', wallSlab(p, 6.4, nx, nz, archOutline(1.5, 3.1, 0.25), 0.06));
    }
    put(wallsM, 'marble', wallSlab([cx, cz], 5.4, nx, nz, [[-10.2, 0], [10.2, 0], [10.2, 0.25], [-10.2, 0.25]], 0.12));
  }
  shapes.push({ kind: 'prism', outline: octagon(CIRCUM + 0.2), bottom: -3, top: 11 });
  // Four porches on the cardinal faces: columns, flat roof, door.
  for (let k = 0; k < 4; k++) {
    const deg = k * 90;
    const [nx, nz] = around(0, 0, 1, deg);
    const rx = nz;
    const rz = -nx;
    const at = (u: number, w: number): XZ => [nx * (APOTHEM + w) + rx * u, nz * (APOTHEM + w) + rz * u];
    put(porchM, 'dark', wallSlab(at(0, 0), 0, nx, nz, [[-1.6, 0], [1.6, 0], [1.6, 4.6], [-1.6, 4.6]], 0.08));
    put(porchM, 'marble', extrude([at(-5, 0), at(5, 0), at(5, 3.6), at(-5, 3.6)], 6.4, 7.2));
    for (const u of [-4.4, -1.6, 1.6, 4.4]) {
      const [x, z] = at(u, 3.1);
      put(porchM, 'marble', tube([x, 0, z], [x, 6.4, z], 0.3, 0.3, { segments: 8 }));
    }
    put(porchM, 'marble', extrude([at(-5.2, -0.2), at(5.2, -0.2), at(5.2, 3.8), at(-5.2, 3.8)], -1, 0.3));
  }
  // Roof ring (with the porches), drum (sixteen windows), gilded dome, finial with the crescent.
  put(porchM, 'lead', extrude(octagon(CIRCUM - 0.6), 11, 11.6));
  put(drumM, 'tile', tube([0, 11.5, 0], [0, 20.4, 0], DRUM_R, DRUM_R, { segments: 32 }));
  put(drumM, 'tileLight', tube([0, 20.4, 0], [0, 21.0, 0], DRUM_R + 0.15, DRUM_R + 0.15, { segments: 32 }));
  for (let k = 0; k < 16; k++) {
    const deg = 11.25 + k * 22.5;
    const [nx, nz] = around(0, 0, 1, deg);
    put(drumM, 'window', wallSlab([nx * (DRUM_R - 0.05), nz * (DRUM_R - 0.05)], 14.4, nx, nz, archOutline(1.6, 4.2, 0.25), 0.12));
  }
  shapes.push({ kind: 'cylinder', base: [0, 11, 0], radius: DRUM_R + 0.15, height: DOME_SPRING - 11 });
  const profile: [number, number][] = [];
  const R = 11.7;
  for (let i = 0; i <= 10; i++) {
    const a = (i / 10) * (Math.PI / 2);
    // A slightly pointed dome: the radius falls off a little faster than a circle near the top.
    profile.push([DOME_SPRING + Math.sin(a) * (DOME_TOP - DOME_SPRING), R * Math.cos(a) ** 1.08]);
  }
  mergeInto(domeM, paintedRevolve(0, 0, profile, 40, plain('gold')));
  shapes.push({ kind: 'frustum', base: [0, DOME_SPRING, 0], height: DOME_TOP - DOME_SPRING - 1, radiusBottom: R, radiusTop: 3 });
  put(finialM, 'gold', tube([0, DOME_TOP - 0.3, 0], [0, 36.2, 0], 0.18, 0.12, { segments: 8 }));
  put(finialM, 'gold', ellipsoid([0, 34.6, 0], [0.45, 0.45, 0.45], 10, 6));
  put(finialM, 'gold', ellipsoid([0, 35.3, 0], [0.35, 0.35, 0.35], 10, 6));
  const crescent = new Soup();
  for (let k = 0; k < 7; k++) {
    const a0 = -Math.PI * 0.8 + (k / 7) * Math.PI * 1.6;
    const a1 = -Math.PI * 0.8 + ((k + 1) / 7) * Math.PI * 1.6;
    crescent.append(tube([Math.sin(a0) * 0.55, 36.4 + Math.cos(a0) * 0.55, 0], [Math.sin(a1) * 0.55, 36.4 + Math.cos(a1) * 0.55, 0], 0.09, 0.09, { segments: 6 }));
  }
  put(finialM, 'gold', crescent);
  shapes.push({ kind: 'cylinder', base: [0, DOME_TOP - 1, 0], radius: 0.6, height: 37 - DOME_TOP + 1 });
}

let generated: { model: Model; shapes: CollisionShape[] } | null = null;

function generate(): { model: Model; shapes: CollisionShape[] } {
  const model = new Model('jerusalem-old-city', PALETTE);
  const shapes: CollisionShape[] = [];
  const sets = {
    walls: new Map(),
    porches: new Map(),
    drum: new Map(),
    dome: new Map(),
    finial: new Map(),
  } as Record<string, Soups>;
  domeOfTheRock(sets.walls, sets.porches, sets.drum, sets.dome, sets.finial, shapes);
  model.node('dome-of-the-rock', [0, 0, 0]);
  model.node('dotr-walls', [0, 0, 0], 'dome-of-the-rock');
  model.add('dotr-walls', sets.walls);
  model.node('dotr-porches-roof', [0, 0, 0], 'dome-of-the-rock');
  model.add('dotr-porches-roof', sets.porches);
  model.node('dotr-drum', [0, 11, 0], 'dome-of-the-rock');
  model.add('dotr-drum', sets.drum);
  model.node('dotr-dome', [0, DOME_SPRING, 0], 'dome-of-the-rock');
  model.add('dotr-dome', sets.dome, 60);
  model.node('dotr-finial', [0, DOME_TOP, 0], 'dome-of-the-rock');
  model.add('dotr-finial', sets.finial);

  const wallM: Soups = new Map();
  walls(wallM);
  wallShapes(shapes);
  model.node('city-walls', [0, 0, 0]);
  model.add('city-walls', wallM, 30);
  const towerM: Soups = new Map();
  towers(towerM, shapes);
  model.node('towers', [0, 0, 0], 'city-walls');
  model.add('towers', towerM, 30);
  const gateM: Soups = new Map();
  gates(gateM, shapes);
  model.node('gates', [0, 0, 0], 'city-walls');
  model.add('gates', gateM, 30);
  return { model, shapes };
}

function once(): { model: Model; shapes: CollisionShape[] } {
  generated ??= generate();
  return generated;
}

/** Strips along the wall where OpenStreetMap buildings give way to it, one per straight run. */
function wallExclusions(): LandmarkExclusion[] {
  const out: LandmarkExclusion[] = [];
  RUNS.forEach((a, k) => {
    const b = k + 1 < RUNS.length ? RUNS[k + 1] : N;
    const pa = pt(a);
    const pb = pt(b);
    const l = Math.hypot(pb.x - pa.x, pb.z - pa.z);
    const nx = -(pb.z - pa.z) / l;
    const nz = (pb.x - pa.x) / l;
    const w = 4;
    out.push({
      kind: 'polygon',
      points: [
        [pa.x + nx * w, pa.z + nz * w],
        [pb.x + nx * w, pb.z + nz * w],
        [pb.x - nx * w, pb.z - nz * w],
        [pa.x - nx * w, pa.z - nz * w],
      ],
    });
  });
  for (const gt of GATES) out.push({ kind: 'circle', centre: [gt.x, gt.z], radiusM: gt.width / 2 + 3 });
  return out;
}

const terrain: LandmarkTerrainZone[] = [{ shape: { kind: 'circle', centre: [0, 0], radiusM: 36 }, mode: 'flatten', heightMslM: PLATFORM_MSL, blendM: 14 }];

const dimensions: PublishedDimension[] = [
  { what: 'Dome of the Rock: outer walls about 11 m high', valueM: 11, toleranceM: 0.2, measure: { kind: 'max', axis: 'y', node: 'dotr-walls' }, source: BRITANNICA_DOME },
  {
    what: 'Dome of the Rock: octagon 50.2 m across the flats (OpenStreetMap outline; sides 20-21.5 m)',
    valueM: 50.2,
    toleranceM: 0.6,
    measure: { kind: 'extent', axis: 'x', node: 'dotr-walls' },
    source: OSM,
  },
  { what: 'Dome of the Rock: drum 24.4 m across (OpenStreetMap dome outline)', valueM: 24.4, toleranceM: 0.5, measure: { kind: 'extent', axis: 'x', node: 'dotr-drum' }, source: OSM },
  { what: 'Dome of the Rock: top of the gilded dome 34 m (OpenStreetMap height)', valueM: 34, toleranceM: 0.3, measure: { kind: 'max', axis: 'y', node: 'dotr-dome' }, source: OSM },
  { what: 'Dome of the Rock: dome about 20 m in diameter (inner; the gilded outer shell is 23.4 m)', valueM: 20.2, toleranceM: 3.3, measure: { kind: 'extent', axis: 'z', node: 'dotr-dome' }, source: WIKI_DOME },
];

const definition: LandmarkDefinition = {
  id: 'jerusalem-old-city',
  anchor: { latDeg: 31.778015, lonDeg: 35.235294 },
  anchorNote: 'Centre of the Dome of the Rock (OpenStreetMap octagon), 9.5 m west and 1.7 m north of the list coordinate.',
  headingDeg: 350.2,
  headingNote:
    'The OpenStreetMap octagon has its faces at 170.2 + k x 45 degrees: +Z looks out of the north face. The walls follow the OpenStreetMap Old City boundary.',
  build: () => once().model,
  get collision() {
    return once().shapes;
  },
  exclusion: [{ kind: 'circle', centre: [0, 0], radiusM: 29 }, ...wallExclusions()],
  terrain,
  placement: {
    samples: Array.from({ length: 8 }, (_, k): XZ => around(0, 0, 31, k * 45 + 22.5)),
    rule: 'median',
    baseY: 0,
    parts: [],
  },
  sources: [
    { label: 'Dome of the Rock (Encyclopaedia Britannica): octagon, outer walls about 11 m high', url: BRITANNICA_DOME },
    { label: 'Dome of the Rock (Wikipedia): dome about 20 m in diameter on a drum with 16 supports, gilded plates, blue Ottoman tiles', url: WIKI_DOME },
    { label: 'Walls of Jerusalem (Wikipedia): 4 018 m long, 12 m high on average, 2.5 m thick, 34 towers, the gates', url: WIKI_WALLS },
    { label: 'OpenStreetMap (via OpenFreeMap tiles): Dome of the Rock octagon (17 m) and dome (34 m), the Old City boundary along the walls, gate positions', url: OSM },
  ],
  dimensions,
};

export default definition;
