#version 330 core
layout (location = 0) out vec4 FragColor;

in vec2 TexCoords;

uniform sampler2D sceneTexture; // Source scene texture
uniform vec2 center; 
uniform float strength;

void main() {
    vec2 dir = TexCoords - center; 
    vec4 color = texture(sceneTexture, TexCoords);

    //Avoid smearing caused by too bright light sources
    float threshold = 1.0; 
    color.rgb = min(color.rgb, vec3(threshold)); 

    float totalWeight = 1.0;
    for (float i = 1.0; i <= 10.0; i++) {
        vec2 offset = dir * (float(i) / 10 )* strength;
        vec4 sampleColor = texture(sceneTexture, TexCoords - offset);
        //Sampling as a blur color also has to be limited
        sampleColor = min(sampleColor, vec4(threshold)); 
        color += sampleColor * 0.1;
        totalWeight += 0.1;
    }

    FragColor = vec4(color.rgb / totalWeight,1.0); 
}
