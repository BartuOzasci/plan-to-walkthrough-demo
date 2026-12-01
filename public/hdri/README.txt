Optional HDRI sky.

Drop an equirectangular .hdr here (e.g. a CC0 file from polyhaven.com, 2k is plenty) and set
CONFIG.sky.hdri.file in src/config.ts, for example: 'hdri/kloofendal_48d_partly_cloudy_2k.hdr'.

It is loaded with three.js HDRLoader (the renamed RGBELoader), prefiltered with PMREM and used
for reflections and the background by day. The time of day still drives the sun; after sunset the
app switches back to the procedural night sky.
