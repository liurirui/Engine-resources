#version 330 core
layout (location = 0) out vec4 SceneColor;
layout (location = 1) out vec4 BloomColor;


in vec3 Normal; 
in vec3 FragPos;
in vec2 UV;

uniform vec3 lightColor;
uniform float lightVisualIntensity;
uniform float lightBloomIntensity;

void main()
{
    SceneColor = vec4(lightColor * lightVisualIntensity, 1.0);
    BloomColor = vec4(lightColor * lightBloomIntensity, 1.0);
}
