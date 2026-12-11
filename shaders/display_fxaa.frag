#version 330 core
out vec4 FragColor;

in vec2 TexCoords;
uniform sampler2D screenTexture;
uniform vec2 pixelSize;
uniform int fxaaLowQuality;

float perceptualLuma(vec3 rgb)
{
    // 输入是色调映射后的线性 RGB，用它估算人眼感知的对比度。
    return sqrt(max(dot(rgb, vec3(0.2126, 0.7152, 0.0722)), 0.0));
}

float lumaAt(vec2 uv)
{
    return perceptualLuma(texture(screenTexture, uv).rgb);
}

void main()
{
    vec4 centerColor = texture(screenTexture, TexCoords);
    float center = perceptualLuma(centerColor.rgb);
    vec2 dx = vec2(pixelSize.x, 0.0);
    vec2 dy = vec2(0.0, pixelSize.y);
    float west = lumaAt(TexCoords - dx);
    float east = lumaAt(TexCoords + dx);
    float south = lumaAt(TexCoords - dy);
    float north = lumaAt(TexCoords + dy);
    float darkest = min(center, min(min(west, east), min(south, north)));
    float brightest = max(center, max(max(west, east), max(south, north)));
    float contrast = brightest - darkest;
    // 低档忽略较弱的亮度跳变、缩短端点搜索，并减少细线的亚像素混合。
    bool lowQuality = fxaaLowQuality != 0;
    float absoluteThreshold = lowQuality ? 1.0 / 16.0 : 1.0 / 32.0;
    float relativeThreshold = lowQuality ? 1.0 / 6.0 : 1.0 / 8.0;
    if (contrast < max(absoluteThreshold, brightest * relativeThreshold)) {
        FragColor = centerColor;
        return;
    }

    float northwest = lumaAt(TexCoords + dy - dx);
    float northeast = lumaAt(TexCoords + dy + dx);
    float southwest = lumaAt(TexCoords - dy - dx);
    float southeast = lumaAt(TexCoords - dy + dx);
    float horizontal = abs(northwest + southwest - 2.0 * west)
        + 2.0 * abs(north + south - 2.0 * center) + abs(northeast + southeast - 2.0 * east);
    float vertical = abs(northwest + northeast - 2.0 * north)
        + 2.0 * abs(west + east - 2.0 * center) + abs(southwest + southeast - 2.0 * south);
    bool horizontalEdge = horizontal >= vertical;
    vec2 across = horizontalEdge ? dy : dx;
    vec2 along = horizontalEdge ? dx : dy;
    float negativeNeighbor = horizontalEdge ? south : west;
    float positiveNeighbor = horizontalEdge ? north : east;
    bool useNegative = abs(negativeNeighbor - center) > abs(positiveNeighbor - center);
    float neighbor = useNegative ? negativeNeighbor : positiveNeighbor;
    if (useNegative) across = -across;

    vec2 edgeCenter = TexCoords + 0.5 * across;
    float edgeLuma = 0.5 * (center + neighbor);
    float endThreshold = max(abs(neighbor - center) * 0.25, 0.0001);
    bool foundNegative = false;
    bool foundPositive = false;
    float negativeDistance = 0.0;
    float positiveDistance = 0.0;
    float negativeDelta = 0.0;
    float positiveDelta = 0.0;
    int searchSteps = lowQuality ? 4 : 8;
    for (int step = 1; step <= searchSteps; ++step) {
        if (!foundNegative) {
            negativeDistance = float(step);
            negativeDelta = lumaAt(edgeCenter - along * negativeDistance) - edgeLuma;
            foundNegative = abs(negativeDelta) >= endThreshold;
        }
        if (!foundPositive) {
            positiveDistance = float(step);
            positiveDelta = lumaAt(edgeCenter + along * positiveDistance) - edgeLuma;
            foundPositive = abs(positiveDelta) >= endThreshold;
        }
        if (foundNegative && foundPositive) break;
    }

    bool nearerNegative = negativeDistance < positiveDistance;
    bool foundNearEnd = nearerNegative ? foundNegative : foundPositive;
    float endDelta = nearerNegative ? negativeDelta : positiveDelta;
    float edgeOffset = 0.0;
    if (foundNearEnd && ((endDelta < 0.0) != (center < edgeLuma))) {
        edgeOffset = 0.5 - min(negativeDistance, positiveDistance) / (negativeDistance + positiveDistance);
    }

    float neighborhood = (2.0 * (north + south + west + east)
        + northwest + northeast + southwest + southeast) / 12.0;
    float subpixel = smoothstep(0.0, 1.0, abs(neighborhood - center) / contrast);
    float subpixelStrength = lowQuality ? 0.5 : 0.75;
    float offset = max(edgeOffset, subpixelStrength * subpixel * subpixel);
    FragColor = vec4(texture(screenTexture, TexCoords + offset * across).rgb, centerColor.a);
}
