/**
 * Every third-party data source the world is assembled from: what it is, its licence, where its
 * terms are, the sentence in those terms that allows this use (quoted verbatim, read on
 * 2026-12-14) and the attribution that has to be displayed.
 *
 * None of these services needs a key or an account. Pure data: safe to import anywhere
 * (an "about" screen can render ATTRIBUTION_LIST).
 */

export interface Attribution {
  /** Short name of the dataset or service. */
  name: string;
  /** What the game uses it for. */
  use: string;
  licence: string;
  /** Home page of the dataset or service. */
  url: string;
  /** Page that carries the terms quoted below. */
  termsUrl: string;
  /** The provider's own words allowing keyless use in an application like this one. */
  termsQuote: string;
  /** The attribution the provider asks for, as plain text. */
  requiredText: string;
  /** The same as HTML for the credit line (anchors only; shown by Cesium's credit display). */
  html: string;
  /** True when the credit must be on screen at all times; false = listed under "Data attribution". */
  onScreen: boolean;
  /**
   * Further credits that belong to this source and are listed under "Data attribution"
   * (plain text, one entry per upstream dataset).
   */
  sources?: readonly string[];
}

const terrain: Attribution = {
  name: 'Terrain Tiles (Mapzen / Tilezen, AWS Open Data)',
  use: 'Terrain heights for the rendered ground and for collision (terrarium PNG tiles, zoom 0 to 14).',
  licence:
    'Open data, attribution required; the individual sources carry their own open licences (see sources)',
  url: 'https://registry.opendata.aws/terrain-tiles/',
  termsUrl: 'https://github.com/tilezen/joerd/blob/master/docs/attribution.md',
  termsQuote:
    'Attribution is required for many terrain tile data providers. Example language is provided below, but you are responsible for ' +
    'researching each project to follow their license terms. [...] Attribution needs to "appear in a place that is reasonable to the medium ' +
    'or means you are utilising." (The AWS Open Data registry entry names this document as the licence and asks: "How to Cite: Terrain Tiles ' +
    'was accessed on DATE from https://registry.opendata.aws/terrain-tiles.")',
  requiredText:
    'Mapzen; ArcticDEM (DigitalGlobe, Inc., National Science Foundation); Commonwealth of Australia (Geoscience Australia); offene Daten ' +
    'Österreichs; Open Government Licence – Canada; EU-DEM (Copernicus); NOAA ETOPO1; INEGI; Land Information New Zealand; Kartverket; ' +
    'Environment Agency; U.S. Geological Survey. The full notices are in `sources`.',
  html:
    'Terrain: <a href="https://registry.opendata.aws/terrain-tiles/" target="_blank" rel="noopener noreferrer">Mapzen Terrain Tiles</a>',
  onScreen: true,
  sources: [
    'Terrain Tiles was accessed from https://registry.opendata.aws/terrain-tiles.',
    'Mapzen.',
    'ArcticDEM terrain data: DEM(s) were created from DigitalGlobe, Inc., imagery and funded under National Science Foundation awards 1043681, 1559691, and 1542736.',
    'Australia terrain data: © Commonwealth of Australia (Geoscience Australia) 2017.',
    'Austria terrain data: © offene Daten Österreichs – Digitales Geländemodell (DGM) Österreich.',
    'Canada terrain data: contains information licensed under the Open Government Licence – Canada.',
    'Europe terrain data: produced using Copernicus data and information funded by the European Union - EU-DEM layers.',
    'Global ETOPO1 terrain data: U.S. National Oceanic and Atmospheric Administration.',
    'Mexico terrain data: source: INEGI, Continental relief, 2016.',
    'New Zealand terrain data: Copyright 2011 Crown copyright (c) Land Information New Zealand and the New Zealand Government (All rights reserved).',
    'Norway terrain data: © Kartverket.',
    'United Kingdom terrain data: © Environment Agency copyright and/or database right 2015. All rights reserved.',
    'United States 3DEP (formerly NED) and global GMTED2010 and SRTM terrain data: courtesy of the U.S. Geological Survey.',
  ],
};

const satellite: Attribution = {
  name: 'EOxCloudless 2016 (Sentinel-2 cloudless mosaic) by EOX IT Services GmbH',
  use: 'Satellite imagery draped over the terrain (WMTS layer s2cloudless, tile matrix set WGS84, levels 0 to 13).',
  licence: 'Creative Commons Attribution 4.0 International (CC BY 4.0)',
  url: 'https://cloudless.eox.at',
  termsUrl: 'https://cloudless.eox.at/documentation/faq/',
  termsQuote:
    'Yes, the 2016 vintage is published under the CC BY 4.0 license. You may use this data as an embedded basemap in commercial mobile apps, ' +
    'B2B portals, video templates, and websites, provided you: Comply with the required attribution. Accept that the free public tile endpoint ' +
    'offers no uptime Service Level Agreement (SLA). Do not resell or redistribute the raw source tiles as a standalone GIS dataset. ' +
    'Accept that a Fair Use Policy applies. [...] Feel free to use the provided service endpoints (WMTS or WMS) directly in your application. ' +
    '(second sentence from https://cloudless.eox.at/license-non-commercial/)',
  requiredText:
    'EOxCloudless https://cloudless.eox.at by EOX IT Services GmbH (Contains modified Copernicus Sentinel data 2016 & 2017)',
  html:
    '<a href="https://cloudless.eox.at" target="_blank" rel="noopener noreferrer">EOxCloudless</a> by EOX IT Services GmbH ' +
    '(Contains modified Copernicus Sentinel data 2016 &amp; 2017)',
  onScreen: true,
};

const naturalEarth: Attribution = {
  name: 'Natural Earth',
  use: 'Natural Earth II colour map bundled with CesiumJS (offline globe and polar regions); 1:10m land polygons for the ocean mask.',
  licence: 'Public domain',
  url: 'https://www.naturalearthdata.com',
  termsUrl: 'https://www.naturalearthdata.com/about/terms-of-use/',
  termsQuote: 'No permission is needed to use Natural Earth. Crediting the authors is unnecessary.',
  requiredText: 'Made with Natural Earth.',
  html: 'Made with <a href="https://www.naturalearthdata.com" target="_blank" rel="noopener noreferrer">Natural Earth</a>',
  onScreen: false,
};

const openFreeMap: Attribution = {
  name: 'OpenFreeMap (OpenMapTiles schema, OpenStreetMap data)',
  use: 'Vector tiles with building footprints and heights.',
  licence: 'OpenStreetMap data: Open Database License (ODbL) 1.0; OpenMapTiles schema: CC BY 4.0',
  url: 'https://openfreemap.org',
  termsUrl: 'https://openfreemap.org/',
  termsQuote:
    'Using our public instance is completely free: there are no limits on the number of map views or requests.',
  requiredText: 'OpenFreeMap © OpenMapTiles Data from OpenStreetMap',
  html:
    '<a href="https://openfreemap.org" target="_blank" rel="noopener noreferrer">OpenFreeMap</a> ' +
    '<a href="https://www.openmaptiles.org/" target="_blank" rel="noopener noreferrer">© OpenMapTiles</a> ' +
    'Data from <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap</a>',
  onScreen: true,
};

const cesium: Attribution = {
  name: 'CesiumJS',
  use: '3D globe renderer (open-source library; no Cesium ion service is used).',
  licence: 'Apache License 2.0',
  url: 'https://cesium.com/platform/cesiumjs/',
  termsUrl: 'https://github.com/CesiumGS/cesium/blob/main/LICENSE.md',
  termsQuote: 'Licensed under the Apache License, Version 2.0.',
  requiredText: 'CesiumJS',
  html: '<a href="https://cesium.com/platform/cesiumjs/" target="_blank" rel="noopener noreferrer">CesiumJS</a>',
  onScreen: false,
};

const openStreetMap: Attribution = {
  name: 'OpenStreetMap',
  use: 'Building footprints, heights and colours (read from the OpenFreeMap vector tiles, extruded by the game).',
  licence: 'Open Data Commons Open Database License (ODbL) 1.0',
  url: 'https://www.openstreetmap.org',
  termsUrl: 'https://www.openstreetmap.org/copyright',
  termsQuote:
    'You are free to copy, distribute, transmit and adapt our data, as long as you credit OpenStreetMap and its contributors. ' +
    '[...] Where you use OpenStreetMap data, you are required to do the following two things: Provide credit to OpenStreetMap ' +
    'by displaying our attribution notice. Make clear that the data is available under the Open Database License. [...] ' +
    'Generally speaking, to make clear that the data is available under the Open Database License, you may link to this copyright page.',
  requiredText: '© OpenStreetMap contributors',
  html: '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap</a> contributors',
  onScreen: true,
};

export const ATTRIBUTIONS = { terrain, satellite, naturalEarth, openFreeMap, cesium, openStreetMap } as const;

/** All sources, for an attribution screen. */
export const ATTRIBUTION_LIST: readonly Attribution[] = Object.values(ATTRIBUTIONS);

/** HTML for a Cesium `Credit` (pair it with `attribution.onScreen`). */
export function creditHtml(attribution: Attribution): string {
  return attribution.html;
}

/** Escapes plain text for use inside credit HTML. */
export function escapeHtml(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}
