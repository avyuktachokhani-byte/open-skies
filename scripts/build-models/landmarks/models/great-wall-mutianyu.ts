/**
 * The Great Wall at Mutianyu, Huairou, north of Beijing: the restored Ming wall (rebuilt 1569)
 * along a forested ridge, from the big corner tower (Tower 1) over the three-tower Mutianyu
 * Pass to Tower 23 high on the ridge: 3.3 km of wall and 27 watchtowers. The wall is built of
 * granite, 7 to 8.5 m high and 4 to 5 m wide on top, crenellated on both sides.
 *
 * The centre line is OpenStreetMap's (ways 85322148 and 85322145, with the spur to Tower 11),
 * resampled every 6 m; the ground under it was read from the game's own terrain (z14) with
 * probe.ts, so the wall rides the ridge as the player sees it. The towers are OpenStreetMap's
 * outlines (centre, bearing and size of each).
 *
 * Model frame: heading 0 (+Z north, +X west); origin on the ground at the centre of Tower 1.
 */
import { Model } from '../../lib/model';
import { Soup } from '../../lib/soup';
import type { V3 } from '../../lib/vec';
import { pointedArch } from '../mughal';
import { beamShape } from '../parts';
import type { CollisionShape, LandmarkDefinition, LandmarkExclusion, PublishedDimension } from '../types';

const PALETTE = {
  granite: { color: '#b2aca0', metallic: 0, roughness: 0.9 },
  walk: { color: '#b3ab9e', metallic: 0, roughness: 0.95 },
  tower: { color: '#aaa499', metallic: 0, roughness: 0.9 },
  dark: { color: '#3b3934', metallic: 0, roughness: 0.95 },
};
type Mat = keyof typeof PALETTE;
type Parts = Partial<Record<Mat, Soup>>;

const WIKI = 'https://en.wikipedia.org/wiki/Mutianyu';
const OSM = 'https://www.openstreetmap.org/way/85322148';

/** Watchtowers: OpenStreetMap name (or way id), centre (x, z), bearing of the first side, its length and the other side. */
const TOWERS: [string, number, number, number, number, number][] = [
  ['Tower 1 (Dajiaolou, the big corner tower)', 0.3, 0.2, 75.5, 15.1, 13.4],
  ['Tower 2', 102.2, 19.6, 97.8, 12.3, 9.7],
  ['Tower 3', 171.2, 57.4, 51.7, 6.2, 9.6],
  ['Mutianyu Pass, east tower', 197.2, 117.0, 135.9, 9.5, 6.9],
  ['Mutianyu Pass (Zhengguantai)', 204.3, 123.9, 132.6, 10.7, 9.0],
  ['Mutianyu Pass, west tower', 212.8, 131.4, 133.1, 12.0, 6.4],
  ['Tower 5', 264.6, 177.9, 115.7, 11.7, 6.6],
  ['Tower 6', 309.1, 269.8, 90.3, 10.4, 11.0],
  ['Tower 7', 340.5, 447.9, 24.3, 11.1, 9.6],
  ['Tower 8', 397.7, 590.0, 157.2, 12.3, 6.8],
  ['Tower 9', 482.2, 661.4, 132.3, 12.3, 8.1],
  ['Tower 10', 521.3, 781.9, 174.7, 13.0, 8.6],
  ['Tower 11', 471.8, 843.3, 88.7, 10.5, 10.3],
  ['Tower 12', 571.8, 1028.5, 174.3, 12.2, 7.7],
  ['Tower 13', 624.1, 1153.9, 69.7, 7.6, 12.7],
  ['Tower 14', 681.4, 1274.0, 96.7, 12.7, 9.1],
  ['Tower between 14 and 15', 765.9, 1303.5, 131.5, 11.7, 7.0],
  ['Tower 15', 863.1, 1407.8, 159.8, 12.7, 9.3],
  ['Tower between 15 and 16', 951.7, 1605.1, 73.9, 9.6, 9.0],
  ['Tower 16', 979.4, 1668.5, 123.2, 11.5, 7.8],
  ['Tower 17', 1085.1, 1752.1, 146.7, 13.6, 9.5],
  ['Tower 18', 1151.8, 1895.9, 6.7, 13.5, 8.4],
  ['Tower 19', 1101.0, 1989.6, 57.1, 13.2, 8.4],
  ['Tower 20', 1215.3, 2119.1, 141.9, 14.8, 10.5],
  ['Tower 21', 1258.8, 2251.3, 163.5, 16.5, 9.6],
  ['Tower 22', 1443.7, 2318.2, 115.8, 9.6, 9.1],
  ['Tower 23', 1603.0, 2388.2, 94.5, 9.6, 18.0],
];
/** The wall's centre line every 6 m from Tower 1 to Tower 23 (OpenStreetMap ways 85322148 and 85322145), model x. */
const PATH_X = [
  0.2, 6.1, 12.0, 18.0, 24.0, 30.0, 36.0, 41.9, 47.9, 53.8, 59.7, 65.3, 70.8, 76.1, 81.4, 86.4,
  91.2, 96.7, 102.5, 108.5, 114.5, 120.4, 126.4, 132.4, 137.8, 143.2, 148.3, 153.0, 156.4, 159.8, 163.8, 167.2,
  170.2, 173.8, 177.6, 181.6, 184.8, 187.7, 190.3, 192.1, 192.4, 192.2, 191.8, 194.6, 198.6, 202.7, 207.0, 211.3,
  215.7, 220.0, 224.4, 228.9, 233.2, 237.5, 241.9, 246.3, 250.8, 255.3, 260.4, 265.6, 271.1, 276.5, 281.9, 287.4,
  292.8, 298.0, 303.0, 307.6, 311.3, 311.2, 311.0, 310.9, 310.7, 310.4, 310.2, 309.9, 309.7, 309.4, 309.1, 308.9,
  310.7, 312.4, 314.1, 315.8, 317.8, 320.4, 323.2, 326.8, 330.9, 335.0, 338.9, 342.5, 345.6, 348.7, 351.7, 354.7,
  357.5, 359.1, 360.5, 361.4, 362.2, 362.3, 361.7, 360.7, 359.0, 357.1, 355.2, 353.3, 351.6, 349.7, 346.8, 343.1,
  339.4, 338.4, 340.5, 342.8, 345.3, 347.9, 350.4, 353.0, 355.3, 357.6, 359.8, 362.5, 365.2, 367.7, 370.2, 372.9,
  375.7, 378.5, 381.3, 384.2, 387.0, 389.9, 392.6, 393.6, 394.6, 396.1, 397.9, 401.6, 405.5, 409.4, 414.3, 419.2,
  424.3, 429.3, 434.3, 439.1, 443.8, 448.5, 453.2, 457.8, 462.6, 467.4, 472.2, 477.0, 481.1, 485.4, 489.8, 494.2,
  498.8, 503.6, 508.5, 513.4, 517.5, 521.2, 524.9, 527.7, 529.5, 531.0, 531.8, 531.5, 531.2, 530.9, 529.3, 526.8,
  523.8, 520.7, 520.0, 520.4, 521.1, 521.9, 523.3, 524.7, 524.7, 524.2, 523.5, 522.1, 520.7, 519.6, 518.6, 518.1,
  519.1, 521.9, 524.6, 527.3, 530.3, 533.5, 536.0, 538.8, 542.1, 545.4, 548.8, 553.0, 557.9, 562.3, 566.4, 570.5,
  573.4, 575.9, 578.5, 579.7, 580.9, 582.2, 583.5, 584.8, 585.4, 585.1, 584.9, 583.5, 581.8, 580.3, 578.4, 575.6,
  573.0, 572.1, 573.0, 574.7, 576.4, 578.2, 580.4, 582.9, 585.4, 588.3, 591.1, 594.3, 597.5, 599.9, 602.1, 604.4,
  606.5, 608.6, 610.8, 612.9, 615.0, 617.2, 619.4, 621.6, 623.8, 626.0, 628.2, 630.4, 632.7, 635.0, 637.4, 639.7,
  642.1, 644.5, 646.8, 649.1, 651.4, 653.7, 656.3, 658.8, 661.4, 664.0, 666.5, 669.1, 671.5, 673.9, 678.8, 684.2,
  690.2, 695.7, 701.1, 706.8, 712.5, 718.1, 723.8, 729.6, 734.6, 739.1, 742.9, 746.4, 750.0, 753.6, 757.2, 760.6,
  764.4, 768.9, 773.4, 778.0, 782.6, 787.5, 792.5, 797.5, 802.9, 808.8, 814.7, 820.7, 826.6, 832.4, 837.1, 840.7,
  844.2, 847.5, 850.5, 853.6, 855.6, 857.7, 858.9, 859.9, 860.7, 861.4, 862.0, 863.8, 867.5, 871.1, 875.2, 879.6,
  884.0, 888.4, 892.8, 896.9, 900.6, 904.3, 907.9, 911.5, 914.7, 917.6, 919.6, 921.0, 921.9, 922.6, 923.4, 924.3,
  925.1, 927.5, 930.3, 933.4, 937.1, 938.5, 939.7, 940.3, 941.1, 942.3, 943.5, 944.5, 945.5, 947.1, 948.7, 950.4,
  952.2, 953.7, 955.2, 956.7, 958.2, 960.3, 962.5, 965.0, 967.6, 970.1, 972.5, 975.3, 980.0, 985.0, 990.2, 995.7,
  1001.6, 1007.5, 1013.1, 1018.7, 1024.2, 1029.1, 1033.7, 1038.2, 1042.7, 1047.1, 1050.7, 1054.2, 1057.7, 1061.3, 1065.0, 1069.3,
  1073.4, 1076.7, 1080.3, 1084.1, 1087.3, 1090.6, 1094.1, 1098.2, 1103.2, 1108.2, 1113.6, 1119.0, 1124.5, 1130.0, 1135.5, 1141.1,
  1146.4, 1151.2, 1154.5, 1157.3, 1159.5, 1160.4, 1160.6, 1160.2, 1159.4, 1158.4, 1157.5, 1157.0, 1156.4, 1155.9, 1155.4, 1154.8,
  1154.2, 1153.2, 1152.6, 1152.9, 1153.3, 1153.6, 1154.3, 1155.1, 1155.7, 1156.3, 1156.9, 1157.5, 1158.2, 1153.6, 1148.2, 1142.9,
  1137.6, 1132.2, 1126.9, 1121.5, 1116.1, 1110.8, 1105.4, 1102.0, 1106.8, 1111.5, 1116.0, 1120.0, 1123.4, 1126.8, 1130.2, 1133.5,
  1136.7, 1140.0, 1143.3, 1146.6, 1150.0, 1153.4, 1156.8, 1160.2, 1163.6, 1167.0, 1170.4, 1174.2, 1178.0, 1181.9, 1185.7, 1189.5,
  1194.0, 1198.8, 1203.8, 1209.3, 1214.7, 1218.9, 1223.1, 1227.2, 1230.7, 1234.1, 1237.1, 1239.8, 1241.8, 1243.8, 1245.8, 1247.7,
  1249.2, 1250.8, 1252.3, 1253.9, 1255.0, 1255.8, 1255.5, 1255.0, 1254.8, 1255.3, 1256.5, 1257.5, 1259.3, 1265.0, 1270.9, 1276.8,
  1282.5, 1288.2, 1293.9, 1299.6, 1305.3, 1311.0, 1316.7, 1322.5, 1328.3, 1334.1, 1339.9, 1345.8, 1351.7, 1357.3, 1362.8, 1368.4,
  1373.8, 1379.2, 1384.6, 1389.9, 1395.1, 1399.9, 1404.8, 1409.7, 1414.8, 1420.0, 1425.1, 1430.3, 1435.5, 1440.9, 1446.2, 1451.7,
  1457.2, 1462.6, 1468.1, 1473.5, 1479.0, 1484.5, 1489.9, 1495.4, 1501.0, 1506.7, 1512.5, 1518.2, 1524.0, 1529.8, 1535.6, 1541.4,
  1547.2, 1552.6, 1558.0, 1563.5, 1569.0, 1574.4, 1579.8, 1585.2, 1590.6, 1596.0, 1601.4, 1605.2, 1604.4, 1604.3,
];
const PATH_Z = [
  0.4, -0.6, -1.7, -2.4, -2.5, -2.6, -2.7, -2.4, -1.4, -0.5, 0.5, 2.7, 5.1, 7.8, 10.6, 14.0,
  17.5, 19.6, 21.0, 21.2, 20.7, 19.7, 19.5, 19.5, 21.9, 24.7, 27.7, 31.5, 36.3, 41.3, 45.8, 50.7,
  55.9, 60.7, 65.3, 69.8, 74.8, 80.1, 85.5, 91.1, 97.1, 103.1, 109.1, 114.0, 118.4, 122.8, 127.0, 131.1,
  135.3, 139.4, 143.5, 147.5, 151.7, 155.8, 159.9, 163.9, 167.9, 171.9, 175.1, 177.9, 180.5, 183.0, 185.5, 188.1,
  190.6, 193.6, 196.9, 200.7, 205.0, 211.0, 217.0, 223.0, 229.0, 235.0, 241.0, 247.0, 252.9, 258.9, 264.9, 270.9,
  276.7, 282.4, 288.2, 293.9, 299.6, 305.0, 310.3, 315.1, 319.4, 323.8, 328.4, 333.1, 338.3, 343.4, 348.6, 353.8,
  359.1, 364.8, 370.7, 376.6, 382.5, 388.5, 394.5, 400.4, 406.1, 411.8, 417.5, 423.2, 428.9, 434.6, 439.9, 444.6,
  449.3, 455.1, 460.7, 466.2, 471.7, 477.1, 482.5, 487.9, 493.5, 499.0, 504.6, 509.9, 515.3, 520.8, 526.2, 531.6,
  536.9, 542.2, 547.5, 552.8, 558.0, 563.3, 568.7, 574.6, 580.5, 586.3, 592.0, 596.6, 601.2, 605.8, 609.3, 612.7,
  616.0, 619.2, 622.5, 626.1, 629.8, 633.5, 637.3, 641.1, 644.8, 648.4, 652.0, 655.5, 659.9, 664.1, 668.2, 672.3,
  676.1, 679.6, 683.1, 686.7, 691.0, 695.7, 700.4, 705.6, 711.3, 717.1, 723.0, 729.0, 735.0, 741.0, 746.7, 752.1,
  757.4, 762.5, 768.4, 774.4, 780.3, 786.2, 792.0, 797.9, 803.8, 809.8, 815.8, 821.6, 827.4, 833.3, 839.2, 845.2,
  851.0, 856.3, 861.7, 867.0, 872.2, 877.3, 882.7, 888.0, 893.0, 898.0, 903.0, 907.3, 910.7, 914.7, 919.1, 923.5,
  928.7, 934.1, 939.5, 945.4, 951.3, 957.1, 963.0, 968.8, 974.7, 980.7, 986.7, 992.5, 998.3, 1004.1, 1009.8, 1015.1,
  1020.4, 1026.2, 1032.1, 1037.8, 1043.6, 1049.3, 1054.9, 1060.3, 1065.8, 1071.0, 1076.3, 1081.4, 1086.5, 1092.0, 1097.5, 1103.1,
  1108.7, 1114.3, 1119.9, 1125.5, 1131.1, 1136.7, 1142.3, 1147.9, 1153.5, 1159.1, 1164.6, 1170.2, 1175.8, 1181.3, 1186.8, 1192.3,
  1197.8, 1203.3, 1208.9, 1214.4, 1220.0, 1225.5, 1230.9, 1236.4, 1241.8, 1247.2, 1252.6, 1258.1, 1263.6, 1269.1, 1272.5, 1274.4,
  1274.4, 1272.0, 1269.5, 1267.5, 1265.5, 1263.6, 1261.6, 1262.2, 1265.3, 1269.2, 1273.8, 1278.7, 1283.5, 1288.3, 1293.1, 1298.1,
  1302.7, 1306.7, 1310.6, 1314.5, 1318.3, 1321.7, 1325.1, 1328.5, 1330.6, 1332.0, 1332.8, 1333.5, 1332.8, 1333.9, 1337.2, 1342.0,
  1346.9, 1351.9, 1357.0, 1362.2, 1367.8, 1373.5, 1379.3, 1385.3, 1391.2, 1397.2, 1403.1, 1408.7, 1413.4, 1418.2, 1422.5, 1426.6,
  1430.7, 1434.7, 1438.9, 1443.3, 1448.0, 1452.7, 1457.5, 1462.3, 1467.3, 1472.6, 1478.2, 1484.0, 1490.0, 1495.9, 1501.9, 1507.8,
  1513.8, 1519.2, 1524.5, 1529.6, 1534.3, 1540.1, 1546.0, 1551.9, 1557.9, 1563.8, 1569.6, 1575.6, 1581.5, 1587.3, 1593.0, 1598.8,
  1604.5, 1610.3, 1616.1, 1622.0, 1627.7, 1633.4, 1638.9, 1644.4, 1649.8, 1655.3, 1660.8, 1665.9, 1669.7, 1673.0, 1676.0, 1678.2,
  1679.2, 1680.3, 1682.3, 1684.6, 1686.9, 1690.2, 1694.1, 1698.0, 1702.1, 1706.1, 1710.9, 1715.8, 1720.6, 1725.5, 1730.2, 1734.3,
  1738.7, 1743.7, 1748.5, 1753.2, 1758.3, 1763.2, 1768.1, 1772.3, 1775.7, 1779.0, 1781.7, 1784.1, 1786.6, 1789.0, 1791.3, 1793.6,
  1796.3, 1799.9, 1804.8, 1810.1, 1815.7, 1821.5, 1827.5, 1833.5, 1839.5, 1845.4, 1851.3, 1857.3, 1863.3, 1869.2, 1875.2, 1881.2,
  1887.1, 1893.1, 1899.0, 1905.0, 1911.0, 1917.0, 1922.9, 1928.9, 1934.8, 1940.8, 1946.8, 1952.8, 1958.7, 1961.9, 1964.6, 1967.3,
  1970.1, 1972.8, 1975.5, 1978.2, 1980.9, 1983.5, 1986.2, 1989.1, 1992.8, 1996.5, 2000.5, 2004.9, 2009.8, 2014.8, 2019.7, 2024.7,
  2029.8, 2034.8, 2039.8, 2044.8, 2049.8, 2054.7, 2059.7, 2064.6, 2069.5, 2074.5, 2079.4, 2084.1, 2088.7, 2093.3, 2097.9, 2102.6,
  2106.5, 2110.0, 2113.3, 2115.9, 2118.4, 2122.7, 2126.9, 2131.4, 2136.2, 2141.1, 2146.3, 2151.7, 2157.3, 2163.0, 2168.7, 2174.4,
  2180.2, 2185.9, 2191.7, 2197.5, 2203.4, 2209.4, 2215.3, 2221.3, 2227.3, 2233.3, 2239.1, 2245.0, 2249.4, 2247.5, 2246.7, 2246.7,
  2248.6, 2250.5, 2252.4, 2254.3, 2256.1, 2258.0, 2259.9, 2261.4, 2263.0, 2264.5, 2265.9, 2267.0, 2268.2, 2270.5, 2272.7, 2274.9,
  2277.5, 2280.1, 2282.8, 2285.5, 2288.6, 2292.1, 2295.6, 2299.1, 2302.2, 2305.3, 2308.3, 2311.4, 2314.3, 2317.0, 2319.7, 2322.2,
  2324.7, 2327.2, 2329.7, 2332.1, 2334.6, 2337.1, 2339.6, 2342.1, 2344.2, 2345.9, 2347.7, 2349.4, 2351.2, 2352.7, 2354.2, 2355.6,
  2357.3, 2359.8, 2362.4, 2364.8, 2367.3, 2369.8, 2372.4, 2375.0, 2377.6, 2380.2, 2382.8, 2386.3, 2392.2, 2393.0,
];
/** Ground under each point of the centre line, metres above the ground at the anchor (591.12 m above sea level). */
const PATH_GROUND = [
  0.0, -0.4, -1.1, -2.3, -3.8, -5.8, -8.1, -10.6, -13.1, -15.5, -17.9, -20.5, -23.2, -25.9, -28.2, -30.2,
  -32.6, -35.3, -38.5, -41.5, -44.0, -45.9, -47.9, -49.5, -52.1, -54.6, -56.9, -58.7, -60.7, -62.7, -64.9, -67.9,
  -71.6, -75.5, -79.5, -82.9, -86.5, -90.0, -93.4, -96.5, -99.1, -101.1, -102.3, -103.4, -104.3, -104.2, -104.1, -104.0,
  -103.8, -103.4, -103.0, -102.8, -102.7, -102.3, -101.7, -101.3, -100.8, -99.9, -98.2, -96.1, -94.1, -91.8, -89.7, -87.9,
  -86.1, -84.5, -83.1, -81.8, -80.7, -78.6, -76.5, -74.9, -73.9, -73.2, -72.5, -71.7, -71.3, -71.2, -71.4, -71.5,
  -71.3, -70.8, -70.0, -69.2, -68.5, -67.7, -67.0, -66.5, -65.9, -65.8, -65.6, -65.5, -65.1, -65.0, -65.0, -65.4,
  -65.9, -66.6, -67.5, -68.6, -69.5, -70.4, -71.3, -72.3, -73.3, -74.3, -75.2, -75.9, -76.5, -77.1, -77.4, -77.6,
  -77.8, -78.1, -78.7, -79.2, -79.6, -79.9, -80.1, -80.6, -81.7, -82.8, -84.0, -84.9, -85.6, -86.2, -87.0, -87.7,
  -88.6, -89.2, -89.7, -90.4, -91.2, -92.0, -92.7, -93.7, -94.8, -95.8, -96.3, -96.1, -95.3, -94.2, -93.2, -92.5,
  -92.0, -91.7, -91.5, -91.2, -91.3, -91.4, -91.5, -91.6, -91.6, -91.4, -90.7, -89.7, -88.3, -86.8, -85.4, -83.8,
  -82.1, -80.1, -78.0, -76.0, -73.6, -71.3, -69.3, -67.6, -66.1, -64.9, -63.7, -62.4, -60.8, -59.0, -57.7, -56.5,
  -55.3, -53.7, -51.5, -49.6, -48.1, -47.1, -46.2, -45.2, -44.1, -43.1, -42.1, -41.4, -40.8, -40.1, -39.6, -39.1,
  -38.3, -36.9, -35.5, -34.2, -32.6, -30.9, -29.7, -28.8, -28.0, -27.6, -27.0, -25.9, -24.6, -23.7, -23.6, -23.8,
  -24.6, -25.7, -27.2, -28.4, -29.2, -29.8, -30.3, -31.0, -31.5, -31.5, -30.9, -29.9, -29.0, -28.3, -28.0, -28.3,
  -28.9, -29.0, -28.3, -27.3, -26.4, -25.7, -25.0, -24.5, -24.2, -23.6, -22.5, -21.0, -19.3, -17.7, -15.9, -13.6,
  -11.5, -9.6, -7.8, -5.9, -4.0, -2.1, -0.0, 1.9, 3.8, 5.9, 8.1, 10.4, 12.7, 15.1, 17.6, 20.4,
  23.2, 26.2, 29.2, 32.1, 34.8, 37.5, 40.2, 42.8, 45.1, 46.9, 48.3, 49.5, 50.8, 52.0, 53.3, 54.5,
  55.5, 56.2, 56.8, 57.3, 57.9, 58.4, 58.5, 58.5, 58.4, 58.0, 57.3, 56.3, 54.6, 52.7, 51.1, 50.1,
  49.3, 48.5, 47.5, 46.2, 44.7, 43.2, 41.3, 39.7, 38.0, 36.4, 35.0, 33.8, 32.1, 31.1, 31.3, 32.5,
  34.1, 35.9, 37.8, 39.4, 40.8, 41.7, 41.8, 41.2, 40.6, 40.3, 40.5, 41.1, 41.7, 42.4, 43.2, 43.3,
  43.4, 42.6, 41.8, 41.2, 41.0, 41.0, 40.8, 40.5, 40.2, 39.8, 39.5, 39.1, 38.9, 38.8, 38.7, 38.8,
  39.0, 39.4, 40.0, 40.7, 41.2, 41.6, 41.8, 41.9, 41.7, 41.2, 40.7, 40.5, 40.4, 40.3, 40.1, 40.0,
  39.9, 39.9, 39.9, 39.6, 39.0, 38.4, 37.5, 36.1, 34.5, 33.0, 31.9, 31.4, 30.8, 30.1, 29.0, 28.3,
  27.9, 27.8, 27.5, 27.1, 26.5, 26.4, 26.7, 27.4, 28.0, 28.6, 29.0, 29.5, 30.1, 30.8, 31.6, 32.3,
  32.8, 33.3, 33.7, 34.2, 35.1, 35.6, 35.8, 35.8, 35.6, 35.2, 34.5, 33.9, 33.6, 33.6, 33.7, 33.6,
  33.6, 33.9, 35.0, 36.3, 37.9, 39.1, 39.8, 40.3, 40.7, 41.0, 41.1, 41.0, 40.7, 40.3, 39.8, 39.6,
  39.6, 39.9, 40.5, 41.5, 42.8, 44.5, 46.4, 48.4, 50.6, 53.1, 55.7, 58.3, 60.8, 61.3, 61.8, 62.3,
  62.9, 63.3, 63.4, 63.2, 62.8, 62.4, 62.2, 62.6, 65.9, 68.9, 71.9, 74.8, 77.8, 80.1, 82.5, 85.2,
  88.5, 92.2, 95.9, 99.1, 102.3, 105.5, 108.5, 111.4, 114.3, 117.1, 120.1, 123.2, 125.9, 128.4, 131.3, 135.1,
  139.8, 145.2, 150.9, 156.1, 160.5, 165.1, 169.1, 172.6, 175.9, 179.1, 182.0, 184.8, 187.5, 190.0, 191.9, 193.4,
  194.9, 196.8, 199.1, 201.5, 204.1, 206.8, 209.6, 212.3, 214.7, 216.8, 218.9, 220.8, 222.4, 223.1, 224.1, 225.2,
  226.9, 228.4, 229.4, 230.1, 230.5, 230.6, 230.6, 230.5, 230.6, 230.9, 231.4, 231.8, 232.1, 232.0, 231.3, 230.4,
  229.9, 229.5, 229.0, 228.8, 228.6, 228.6, 228.9, 229.6, 230.7, 232.1, 233.5, 234.5, 235.6, 236.5, 237.4, 238.3,
  239.2, 240.3, 241.7, 243.2, 245.0, 247.1, 249.4, 251.7, 253.7, 255.6, 257.6, 259.5, 261.2, 262.6, 263.9, 265.1,
  266.3, 267.5, 268.6, 269.8, 271.4, 273.3, 275.2, 276.8, 278.5, 280.6, 283.0, 284.9, 285.8, 285.9,
];
/** The spur to Tower 11 (OpenStreetMap way 80502613): (x, z, ground). */
const SPUR: [number, number, number][] = [
  [518.0, 849.0, -38.8],
  [495.0, 847.0, -44.3],
  [472.0, 845.0, -49.8],
];

/** Walkway above the ground line (the elevation data rounds off the crest the wall stands on). */
const WALK = 5;
/** The wall's foot, below the ground line, so it meets the slopes on either side. */
const FOOT = -7;
/** Half-widths: outer faces and the inner faces of the parapets (a walkway 4.5 m wide, 'the top is 4 to 5 m wide'). */
const HW_OUT = 2.8;
const HW_IN = 2.25;
const PARAPET = 1.2;
const MERLON = 0.9;
const MERLON_W = 1.6;
const MERLON_PITCH = 2.4;
/** Watchtowers: storey above the walkway, then a crenellated parapet. */
const TOWER_STOREY = 6.5;
const TOWER_PARAPET = 1.0;

function put(parts: Parts, m: Mat, soup: Soup): void {
  const s = parts[m];
  if (s) s.append(soup);
  else parts[m] = soup;
}

interface Run {
  x: number[];
  z: number[];
  ground: number[];
}

/** Walkway height along a run: the ground line smoothed over 30 m, never far below the ground itself. */
function walkway(r: Run): number[] {
  return r.ground.map((g, i) => {
    let sum = 0;
    let n = 0;
    for (let j = Math.max(0, i - 2); j <= Math.min(r.ground.length - 1, i + 2); j++) {
      sum += r.ground[j];
      n++;
    }
    return Math.max(sum / n, g - 1.5) + WALK;
  });
}

/** Unit horizontal normal (to the left of the direction of travel) at each point of a run. */
function normals(r: Run): [number, number][] {
  const n = r.x.length;
  return r.x.map((_, i) => {
    const a = Math.max(0, i - 1);
    const b = Math.min(n - 1, i + 1);
    const dx = r.x[b] - r.x[a];
    const dz = r.z[b] - r.z[a];
    const l = Math.hypot(dx, dz);
    return [dz / l, -dx / l];
  });
}

/** Orient a quad so that it faces along `out`. */
function facing(s: Soup, a: V3, b: V3, c: V3, d: V3, out: V3): void {
  const u: V3 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  const v: V3 = [d[0] - a[0], d[1] - a[1], d[2] - a[2]];
  const n: V3 = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
  if (n[0] * out[0] + n[1] * out[1] + n[2] * out[2] >= 0) s.quad(a, b, c, d);
  else s.quad(a, d, c, b);
}

interface Tower {
  name: string;
  x: number;
  z: number;
  /** Unit vectors along the two sides, and the half-sizes. */
  u: [number, number];
  v: [number, number];
  hu: number;
  hv: number;
  floor: number;
  base: number;
  top: number;
}

/** Is (x, z) inside a tower's footprint grown by `grow`? */
function inTower(towers: readonly Tower[], x: number, z: number, grow: number): boolean {
  return towers.some((t) => {
    const dx = x - t.x;
    const dz = z - t.z;
    return Math.abs(dx * t.u[0] + dz * t.u[1]) < t.hu + grow && Math.abs(dx * t.v[0] + dz * t.v[1]) < t.hv + grow;
  });
}

/**
 * One run of wall: the body and parapets as one strip of cross-sections, and the merlons on
 * both parapets (none inside the towers).
 */
function wallRun(r: Run, towers: readonly Tower[], body: Parts, merlons: Parts, shapes: CollisionShape[]): void {
  const n = r.x.length;
  const w = walkway(r);
  const nrm = normals(r);
  const at = (i: number, side: number, hw: number, y: number): V3 => [r.x[i] + nrm[i][0] * hw * side, y, r.z[i] + nrm[i][1] * hw * side];
  const stone = new Soup();
  const walk = new Soup();
  for (let i = 0; i + 1 < n; i++) {
    const j = i + 1;
    const out = (side: number): V3 => [nrm[i][0] * side, 0, nrm[i][1] * side];
    for (const side of [1, -1]) {
      facing(stone, at(i, side, HW_OUT, r.ground[i] + FOOT), at(j, side, HW_OUT, r.ground[j] + FOOT), at(j, side, HW_OUT, w[j] + PARAPET), at(i, side, HW_OUT, w[i] + PARAPET), out(side));
      facing(stone, at(i, side, HW_OUT, w[i] + PARAPET), at(j, side, HW_OUT, w[j] + PARAPET), at(j, side, HW_IN, w[j] + PARAPET), at(i, side, HW_IN, w[i] + PARAPET), [0, 1, 0]);
      facing(stone, at(i, side, HW_IN, w[i] + PARAPET), at(j, side, HW_IN, w[j] + PARAPET), at(j, side, HW_IN, w[j]), at(i, side, HW_IN, w[i]), out(-side));
    }
    facing(walk, at(i, 1, HW_IN, w[i]), at(j, 1, HW_IN, w[j]), at(j, -1, HW_IN, w[j]), at(i, -1, HW_IN, w[i]), [0, 1, 0]);
  }
  put(body, 'granite', stone);
  put(body, 'walk', walk);

  // Merlons every 2.4 m on both parapets, by distance along the run.
  const cum = [0];
  for (let i = 1; i < n; i++) cum.push(cum[i - 1] + Math.hypot(r.x[i] - r.x[i - 1], r.z[i] - r.z[i - 1]));
  const sample = (s: number): { i: number; f: number } => {
    let i = 0;
    while (i + 2 < n && cum[i + 1] < s) i++;
    return { i, f: Math.min(1, Math.max(0, (s - cum[i]) / (cum[i + 1] - cum[i]))) };
  };
  const point = (s: number, side: number, hw: number, dy: number): V3 => {
    const { i, f } = sample(s);
    const j = i + 1;
    const nx = nrm[i][0] * (1 - f) + nrm[j][0] * f;
    const nz = nrm[i][1] * (1 - f) + nrm[j][1] * f;
    const l = Math.hypot(nx, nz);
    return [r.x[i] * (1 - f) + r.x[j] * f + (nx / l) * hw * side, w[i] * (1 - f) + w[j] * f + dy, r.z[i] * (1 - f) + r.z[j] * f + (nz / l) * hw * side];
  };
  const teeth = new Soup();
  for (let s0 = 0.4; s0 + MERLON_W < cum[n - 1]; s0 += MERLON_PITCH) {
    const s1 = s0 + MERLON_W;
    const mid = point((s0 + s1) / 2, 1, 0, 0);
    if (inTower(towers, mid[0], mid[2], 0.5)) continue;
    for (const side of [1, -1]) {
      const o0 = point(s0, side, HW_OUT, PARAPET);
      const o1 = point(s1, side, HW_OUT, PARAPET);
      const i0 = point(s0, side, HW_IN, PARAPET);
      const i1 = point(s1, side, HW_IN, PARAPET);
      const up = (p: V3): V3 => [p[0], p[1] + MERLON, p[2]];
      const outward: V3 = [o0[0] - i0[0], 0, o0[2] - i0[2]];
      const along: V3 = [o1[0] - o0[0], 0, o1[2] - o0[2]];
      facing(teeth, o0, o1, up(o1), up(o0), outward);
      facing(teeth, i0, i1, up(i1), up(i0), [-outward[0], 0, -outward[2]]);
      facing(teeth, up(o0), up(o1), up(i1), up(i0), [0, 1, 0]);
      facing(teeth, o0, i0, up(i0), up(o0), [-along[0], 0, -along[2]]);
      facing(teeth, o1, i1, up(i1), up(o1), along);
    }
  }
  put(merlons, 'granite', teeth);

  // Collision: a sloping box every 4 points (24 m), from the foot of the walkway to between the parapet and the merlon tops.
  for (let i = 0; i + 1 < n; i += 4) {
    const j = Math.min(n - 1, i + 4);
    const top = (k: number): number => w[k] + PARAPET + 0.6;
    const deep = 9;
    const a: V3 = [r.x[i], top(i) - deep / 2, r.z[i]];
    const b: V3 = [r.x[j], top(j) - deep / 2, r.z[j]];
    const slope = Math.abs(b[1] - a[1]) / Math.hypot(b[0] - a[0], b[2] - a[2]);
    shapes.push(beamShape(a, b, HW_OUT * 2, deep / Math.sqrt(1 + slope * slope), [0, 1, 0], undefined, 1));
  }
}

/** Ground and walkway at the point of the runs nearest to (x, z). */
function nearest(runs: readonly Run[], x: number, z: number): { ground: number; walk: number } {
  let best = { d: Infinity, ground: 0, walk: 0 };
  for (const r of runs) {
    const w = walkway(r);
    r.x.forEach((px, i) => {
      const d = Math.hypot(px - x, r.z[i] - z);
      if (d < best.d) best = { d, ground: r.ground[i], walk: w[i] };
    });
  }
  return best;
}

function towerOf(runs: readonly Run[], t: (typeof TOWERS)[number]): Tower {
  const [name, x, z, bearing, a, b] = t;
  const br = (bearing * Math.PI) / 180;
  const u: [number, number] = [-Math.sin(br), Math.cos(br)];
  const v: [number, number] = [-u[1], u[0]];
  const { ground, walk } = nearest(runs, x, z);
  const big = name.startsWith('Tower 1 ') || name.startsWith('Mutianyu Pass (') ? 1.5 : 0;
  return { name, x, z, u, v, hu: a / 2, hv: b / 2, floor: walk, base: ground + FOOT - 2, top: walk + TOWER_STOREY + big };
}

/** A watchtower: a block with arched windows on every side and a crenellated parapet. */
function towerSoup(t: Tower, p: Parts, shapes: CollisionShape[], part?: string): void {
  const pt = (du: number, dv: number, y: number): V3 => [t.x + t.u[0] * du + t.v[0] * dv, y, t.z + t.u[1] * du + t.v[1] * dv];
  const block = (hu: number, hv: number, y0: number, y1: number): Soup => {
    const s = new Soup();
    const c = [pt(-hu, -hv, 0), pt(hu, -hv, 0), pt(hu, hv, 0), pt(-hu, hv, 0)];
    for (let k = 0; k < 4; k++) {
      const a = c[k];
      const b = c[(k + 1) % 4];
      const mid: V3 = [(a[0] + b[0]) / 2 - t.x, 0, (a[2] + b[2]) / 2 - t.z];
      facing(s, [a[0], y0, a[2]], [b[0], y0, b[2]], [b[0], y1, b[2]], [a[0], y1, a[2]], mid);
    }
    facing(s, [c[0][0], y1, c[0][2]], [c[1][0], y1, c[1][2]], [c[2][0], y1, c[2][2]], [c[3][0], y1, c[3][2]], [0, 1, 0]);
    return s;
  };
  put(p, 'tower', block(t.hu, t.hv, t.base, t.top));
  // A cornice, the parapet round the roof and its merlons.
  put(p, 'granite', block(t.hu + 0.25, t.hv + 0.25, t.top - 0.3, t.top));
  const rim = new Soup();
  const merl = new Soup();
  const y0 = t.top;
  const y1 = t.top + TOWER_PARAPET;
  for (const [axis, half, other] of [
    ['u', t.hu, t.hv],
    ['v', t.hv, t.hu],
  ] as const) {
    for (const side of [1, -1]) {
      const q = (along: number, across: number, y: number): V3 => (axis === 'u' ? pt(along, side * across, y) : pt(side * across, along, y));
      const out: V3 = axis === 'u' ? [t.v[0] * side, 0, t.v[1] * side] : [t.u[0] * side, 0, t.u[1] * side];
      facing(rim, q(-half, other, y0), q(half, other, y0), q(half, other, y1), q(-half, other, y1), out);
      facing(rim, q(-half, other - 0.5, y0), q(half, other - 0.5, y0), q(half, other - 0.5, y1), q(-half, other - 0.5, y1), [-out[0], 0, -out[2]]);
      facing(rim, q(-half, other, y1), q(half, other, y1), q(half, other - 0.5, y1), q(-half, other - 0.5, y1), [0, 1, 0]);
      const count = Math.max(2, Math.round((half * 2) / MERLON_PITCH));
      for (let k = 0; k < count; k++) {
        const c = -half + ((k + 0.5) * half * 2) / count;
        const a0 = c - 0.65;
        const a1 = c + 0.65;
        const top = y1 + 0.8;
        const along: V3 = axis === 'u' ? [t.u[0], 0, t.u[1]] : [t.v[0], 0, t.v[1]];
        facing(merl, q(a0, other, y1), q(a1, other, y1), q(a1, other, top), q(a0, other, top), out);
        facing(merl, q(a0, other - 0.5, y1), q(a1, other - 0.5, y1), q(a1, other - 0.5, top), q(a0, other - 0.5, top), [-out[0], 0, -out[2]]);
        facing(merl, q(a0, other, top), q(a1, other, top), q(a1, other - 0.5, top), q(a0, other - 0.5, top), [0, 1, 0]);
        facing(merl, q(a0, other, y1), q(a0, other - 0.5, y1), q(a0, other - 0.5, top), q(a0, other, top), [-along[0], 0, -along[2]]);
        facing(merl, q(a1, other, y1), q(a1, other - 0.5, y1), q(a1, other - 0.5, top), q(a1, other, top), along);
      }
      // Arched windows (round-headed), 2 or 3 to a side, in the storey above the walkway.
      const windows = half * 2 > 11 ? 3 : 2;
      const dark = new Soup();
      for (let k = 0; k < windows; k++) {
        const c = -half + ((k + 0.5) * half * 2) / windows;
        const arch = pointedArch(c, 0.7, t.floor + 2.6, 0.7, 4);
        const ring: V3[] = [q(c - 0.7, other + 0.05, t.floor + 1.2), ...arch.map(([a, y]) => q(a, other + 0.05, y)), q(c + 0.7, other + 0.05, t.floor + 1.2)];
        const centre = q(c, other + 0.05, t.floor + 2.2);
        for (let m = 0; m < ring.length; m++) {
          const a = ring[m];
          const b = ring[(m + 1) % ring.length];
          const nrm: V3 = out;
          const e1: V3 = [a[0] - centre[0], a[1] - centre[1], a[2] - centre[2]];
          const e2: V3 = [b[0] - centre[0], b[1] - centre[1], b[2] - centre[2]];
          const cr: V3 = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
          if (cr[0] * nrm[0] + cr[1] * nrm[1] + cr[2] * nrm[2] >= 0) dark.tri(centre, a, b);
          else dark.tri(centre, b, a);
        }
      }
      put(p, 'dark', dark);
    }
  }
  put(p, 'granite', rim);
  put(p, 'granite', merl);
  const height = y1 + 0.8 - t.base;
  const shape: CollisionShape = {
    kind: 'box',
    centre: [t.x, t.base + height / 2, t.z],
    size: [t.hu * 2, height, t.hv * 2],
    axes: [
      [t.u[0], 0, t.u[1]],
      [0, 1, 0],
      [t.v[0], 0, t.v[1]],
    ],
  };
  shapes.push(part === undefined ? shape : { ...shape, part });
}

const MAIN: Run = { x: PATH_X, z: PATH_Z, ground: PATH_GROUND };
const SPUR_RUN: Run = { x: SPUR.map((p) => p[0]), z: SPUR.map((p) => p[1]), ground: SPUR.map((p) => p[2]) };
/** Towers that get a node of their own (for the dimension checks). */
const OWN_NODE: Record<string, string> = {
  'Tower 1 (Dajiaolou, the big corner tower)': 'tower-1',
  'Mutianyu Pass, east tower': 'pass-east',
  'Mutianyu Pass, west tower': 'pass-west',
  'Tower 23': 'tower-23',
};

function generate(): { model: Model; shapes: CollisionShape[] } {
  const model = new Model('great-wall-mutianyu', PALETTE);
  const shapes: CollisionShape[] = [];
  const runs = [MAIN, SPUR_RUN];
  const towers = TOWERS.map((t) => towerOf(runs, t));

  const body: Parts = {};
  const merlons: Parts = {};
  for (const r of runs) wallRun(r, towers, body, merlons, shapes);
  model.add(model.node('wall', [0, 0, 0]), body as Record<string, Soup>, 30);
  model.add(model.node('merlons', [0, 0, 0]), merlons as Record<string, Soup>, 179);

  const rest: Parts = {};
  for (const t of towers) {
    const own = OWN_NODE[t.name];
    if (own) {
      const p: Parts = {};
      towerSoup(t, p, shapes);
      model.add(model.node(own, [t.x, t.floor, t.z]), p as Record<string, Soup>, 30);
    } else {
      towerSoup(t, rest, shapes);
    }
  }
  model.add(model.node('towers', [0, 0, 0]), rest as Record<string, Soup>, 30);
  return { model, shapes };
}

let generated: { model: Model; shapes: CollisionShape[] } | null = null;
function once(): { model: Model; shapes: CollisionShape[] } {
  generated ??= generate();
  return generated;
}

/** The OpenStreetMap wall and tower outlines along the line: a band 20 m either side, in pieces of 120 m. */
function exclusion(): LandmarkExclusion[] {
  const zones: LandmarkExclusion[] = [];
  const nrm = normals(MAIN);
  const n = PATH_X.length;
  for (let i0 = 0; i0 < n - 1; i0 += 20) {
    const i1 = Math.min(n - 1, i0 + 21);
    const left: [number, number][] = [];
    const right: [number, number][] = [];
    for (let i = i0; i <= i1; i++) {
      left.push([PATH_X[i] + nrm[i][0] * 20, PATH_Z[i] + nrm[i][1] * 20]);
      right.push([PATH_X[i] - nrm[i][0] * 20, PATH_Z[i] - nrm[i][1] * 20]);
    }
    zones.push({ kind: 'polygon', points: [...left, ...right.reverse()] });
  }
  zones.push({ kind: 'circle', centre: [SPUR[2][0], SPUR[2][1]], radiusM: 16 });
  return zones;
}

const dimensions: PublishedDimension[] = [
  { what: 'Tower 1 to Tower 23, east-west (OpenStreetMap, 1602.7 m)', valueM: 1602.7, toleranceM: 2, measure: { kind: 'distance', nodes: ['tower-1', 'tower-23'], axis: 'x' }, source: OSM },
  { what: 'Tower 1 to Tower 23, north-south (OpenStreetMap, 2388.0 m)', valueM: 2388, toleranceM: 2, measure: { kind: 'distance', nodes: ['tower-1', 'tower-23'], axis: 'z' }, source: OSM },
  { what: 'the two flanking towers of the three-tower Mutianyu Pass, apart (OpenStreetMap, 21.2 m)', valueM: 21.2, toleranceM: 1, measure: { kind: 'distance', nodes: ['pass-east', 'pass-west'] }, source: OSM },
  { what: 'climb from Tower 1 to Tower 23 (elevation data under the line: 285.9 m)', valueM: 285.9, toleranceM: 4, measure: { kind: 'distance', nodes: ['tower-1', 'tower-23'], axis: 'y' }, source: OSM },
];

const definition: LandmarkDefinition = {
  id: 'great-wall-mutianyu',
  anchor: { latDeg: 40.42907, lonDeg: 116.56818 },
  anchorNote: 'The list coordinate: the centre of Tower 1 (the big corner tower) where OpenStreetMap\'s line of the restored wall begins.',
  headingDeg: 0,
  headingNote: 'No axis of its own: the wall follows OpenStreetMap\'s line; +Z is north.',
  build: () => once().model,
  get collision() {
    return once().shapes;
  },
  exclusion: exclusion(),
  placement: { samples: [[0, 0]], rule: 'median', baseY: 0, parts: [] },
  sources: [
    { label: 'Mutianyu (Wikipedia): 7 to 8.5 m high, 4 to 5 m wide on top, granite, crenellated on both sides, the three-tower pass, 22 watchtowers on 2,250 m', url: WIKI },
    { label: 'OpenStreetMap: the line of the wall (ways 85322148, 85322145, 80502613) and the outlines of Towers 1-23', url: OSM },
  ],
  dimensions,
};

export default definition;
