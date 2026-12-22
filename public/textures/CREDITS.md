# Texture credits

Earth day, night, elevation, roughness and cloud maps by
[Solar System Scope](https://www.solarsystemscope.com/textures/), licensed under
[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Resized and merged by the
[three.js](https://github.com/mrdoob/three.js) project, then recompressed for this site.

`earth-surface*.jpg` is packed: R = elevation, G = roughness (low = water), B = clouds.

`earth-*-8k.jpg` add fine land detail from NASA Blue Marble, served by the USGS National Map
(public domain), and elevation from [Terrain Tiles](https://registry.opendata.aws/terrain-tiles/)
on AWS. Built by `scripts/build-globe-8k.py`, where R in the surface map is the square root of height.
