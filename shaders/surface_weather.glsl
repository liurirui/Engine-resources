// 同时输出速度和法线时也要采样天气材质，保证 AO、SSR 和前向照明使用相同的表面。
float snowLayer = 0.0;
float puddleLayer = 0.0;

#if (!defined(ENGINE_RIGID_VELOCITY) || defined(ENGINE_NORMAL_ROUGHNESS)) && !defined(MATERIAL_OUTDOOR_SKY) && !defined(MATERIAL_LAKE) && !defined(VULKAN)
#include "precipitation.glsl"
uniform float weatherResponse;
uniform sampler2D heightMap;
uniform bool hasHeightMap;
uniform vec3 groundWeather; // 湿润度、积水量、积雪量
uniform vec3 surfaceClimate; // 秒、雨滴强度、积雪坡度上限的余弦
uniform float shoreHeight;

float weatherSeed(vec2 cell) {
    vec3 p = fract(cell.xyx * vec3(.1031, .1030, .0973));
    p += dot(p, p.yzx + 33.33);
    return fract((p.x + p.y) * p.z);
}

float weatherNoise(vec2 p) {
    vec2 cell = floor(p);
    vec2 t = smoothstep(vec2(0.0), vec2(1.0), fract(p));
    return mix(mix(weatherSeed(cell), weatherSeed(cell + vec2(1, 0)), t.x),
               mix(weatherSeed(cell + vec2(0, 1)), weatherSeed(cell + vec2(1)), t.x), t.y);
}

// 细绳、旗帜等窄遮挡下仍能飘入雪花。只在遮蔽处查看周围四个方向，完整屋顶下仍为零。
float driftingSnowExposure(vec3 position, float bias, float sky) {
    if (sky >= 1.0) return sky;
    const vec3 dx = vec3(.72, 0.0, .36);
    const vec3 dz = vec3(-.36, 0.0, .72);
    float neighbors = openSky(position + dx, bias, true) + openSky(position - dx, bias, true)
                    + openSky(position + dz, bias, true) + openSky(position - dz, bias, true);
    return mix(sky, 1.0, smoothstep(.5, 3.5, neighbors));
}

// 每格的圆环在碰到边界之前消失。两组不同方向的格子交错，远处随像素足迹淡出。
vec2 rainRing(vec2 p, float seconds) {
    vec2 cell = floor(p);
    float seed = weatherSeed(cell);
    float age = fract(seed + seconds * (1.6 + seed));
    vec2 offset = fract(p) - .5 - .36 * (vec2(seed, weatherSeed(cell.yx + 8.0)) - .5);
    float radius = length(offset);
    float d = radius - age * .29;
    float wave = sin(d * 105.0) * exp(-1100.0 * d * d) * (1.0 - age);
    return offset * (wave / max(radius, .001));
}

void applySurfaceWeather(inout vec3 albedo, inout vec3 N, inout vec2 mr) {
    if (!hasPrecipitationDepth || alphaMode == 2 || weatherResponse <= 0.0 ||
        !any(greaterThan(groundWeather, vec3(0.0)))) return;
    vec3 position = fs_in.FragPos;
    vec3 geometric = normalize(fs_in.Normal);
    if (doubleSided && !gl_FrontFacing) geometric = -geometric;
    float up = max(geometric.y, 0.0);
    float footprint = length(fwidth(position.xz));
    // 复用底色的 UV 变换。先在连续控制流中取样，避免遮挡边沿的隐式导数失效。
    float cracks = 0.0;
    if (hasHeightMap && (groundWeather.y > 0.0 || groundWeather.z > 0.0)) {
        vec2 uv = materialUV(fs_in.TexCoords, fs_in.TexCoords1, baseColorScaleSet, baseColorOffsetRotation);
        float height = texture(heightMap, uv, materialMipBias).r;
        cracks = 1.0 - smoothstep(.1, .67, height);
    }
    if (up <= .01 || position.y <= shoreHeight) return;

    // 按投影纹素的世界跨度及坡度给深度留出余量，避免斜屋顶自行遮挡。
    float slope = length(geometric.xz) / max(up, .25);
    float bias = (.025 + .23 * slope) / 512.0;
    float sky = openSky(position, bias, true);
    float aboveWater = smoothstep(0.0, .45, position.y - shoreHeight);
    float exposed = sky * aboveWater;
    float snowExposure = groundWeather.z > 0.0 ? driftingSnowExposure(position, bias, sky) * aboveWater : 0.0;
    if (exposed <= 0.0 && snowExposure <= 0.0) return;

    vec2 xz = position.xz;
    float broad = weatherNoise(xz * .41);
    // 像素足迹已经盖住整层细节时，直接取淡出终值，避免远景继续计算噪声。
    float detail = footprint >= .3 ? .5 : mix(weatherNoise(xz * 3.7), .5, smoothstep(.05, .3, footprint));
    float grain = footprint >= .09 ? .5 : mix(weatherNoise(xz * 11.9), .5, smoothstep(.015, .09, footprint));
    float relief = broad * .62 + detail * .25 + grain * .13;
    float wet = groundWeather.x * exposed * weatherResponse * smoothstep(.05, .6, up);
    float flatArea = smoothstep(.955, .998, up);
    float flood = groundWeather.y * exposed * weatherResponse;
    float pool = smoothstep(.0, .21, flood - .27 - 1.01 * relief);
    puddleLayer = flatArea * max(pool, cracks * smoothstep(0.0, .38, flood));

    // 雪带随地形展开。扰动低频采样位置，打散正方形格点，坡面在临界角附近逐渐露出底色。
    if (snowExposure > 0.0) {
        float snowSlope = smoothstep(surfaceClimate.z, min(1.0, surfaceClimate.z + .36), up);
        float amount = groundWeather.z * snowExposure * weatherResponse;
        vec2 driftUV = mat2(.8, .6, -.6, .8) * xz * .31 + .51 * vec2(broad, detail);
        float drift = weatherNoise(driftUV);
        // 砖缝与瓦沟先留住薄雪，深度只偏移覆盖边界，不会让零降雪量的表面发白。
        float threshold = .19 + .31 * drift + .19 * broad + .19 * detail + .14 * grain;
        threshold = max(.14, threshold - .23 * cracks);
        float coverage = smoothstep(threshold - .13, threshold + .15, amount * mix(.6, 1.0, snowSlope));
        snowLayer = coverage * snowSlope * (.78 + .16 * drift);
    }
    puddleLayer *= 1.0 - snowLayer;

    wet *= .72 + .28 * broad;
    albedo *= 1.0 - wet * (.47 - .12 * detail) * (1.0 - mr.x);
    mr.y = mix(mr.y, max(.14, mr.y * .52), wet * step(.14, mr.y));
    if (puddleLayer > 0.0) {
        vec2 waves = vec2(0.0);
        if (surfaceClimate.y > 0.0 && footprint < .08) {
            mat2 rotation = mat2(.8, .6, -.6, .8);
            waves = rainRing(xz * 1.7, surfaceClimate.x);
            waves += transpose(rotation) * rainRing(rotation * xz * 2.1 + 13.3, surfaceClimate.x);
            waves *= .15 * surfaceClimate.y * (1.0 - smoothstep(.012, .08, footprint));
        }
        N = normalize(mix(N, vec3(waves.x, 1.0, waves.y), puddleLayer));
        mr.y = mix(mr.y, .13, puddleLayer);
    }
    // 厚覆盖时削弱砖纹，保留屋顶大坡度及雪面自身的细小起伏。
    if (snowLayer > 0.0) {
        vec2 grains = vec2(0.0);
        if (footprint < .3) {
            grains = vec2(detail, weatherNoise(xz * 3.7 + 19.0)) - .5;
            grains *= .16 * (1.0 - smoothstep(.05, .3, footprint));
        }
        vec3 snowNormal = normalize(geometric + vec3(grains.x, .055, grains.y));
        N = normalize(mix(N, snowNormal, snowLayer * .94));
        albedo = mix(albedo, vec3(.78, .855, .94) * (.78 + .16 * detail + .09 * grain + .10 * broad), snowLayer);
        mr = mix(mr, vec2(0.0, .79), snowLayer);
    }
}
#else
void applySurfaceWeather(inout vec3 albedo, inout vec3 N, inout vec2 mr) {}
#endif
