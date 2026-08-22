#version 330 core
layout (location = 0) out vec4 FragColor;

in vec2 TexCoords;

uniform sampler2D sceneTexture; // Source scene texture
uniform sampler2D lastTexture;  

void main() {
    vec3 color = texture(sceneTexture, TexCoords).rgb;
    vec3 blur  = texture(lastTexture, TexCoords).rgb;
     
    //Avoid smearing caused by too bright light sources
    float threshold = 1.0; 
    color = min(color, vec3(threshold)); 
    blur = min(blur, vec3(threshold));

    // Interpolate the current frame and the previous frame to achieve the effect of motion blur
    vec3 result = mix(color, blur, 0.9f); 

    FragColor=vec4(result,1.0);
}
