#version 330 core
layout (location = 0) out vec4 SceneColor;
uniform vec3 lightColor;
uniform float lightVisualIntensity;

void main()
{
    SceneColor = vec4(lightColor * lightVisualIntensity, 1.0);
}
