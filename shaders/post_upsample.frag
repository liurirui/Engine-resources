#version 330 core
layout (location = 0) out vec4 FragColor;

in vec2 TexCoords;

uniform sampler2D curMipDownSampletexture; 
uniform sampler2D lastMipUpSampletexture; 
uniform vec2 textureSize;

void main() {
   vec3 result = vec3(0.0);
    result += texture(lastMipUpSampletexture, TexCoords + vec2(textureSize.x, textureSize.y)).rgb;
    result += texture(lastMipUpSampletexture, TexCoords + vec2(textureSize.x, -textureSize.y)).rgb;
    result += texture(lastMipUpSampletexture, TexCoords + vec2(-textureSize.x, textureSize.y)).rgb;
    result += texture(lastMipUpSampletexture, TexCoords + vec2(-textureSize.x, -textureSize.y)).rgb;
    result += texture(curMipDownSampletexture, TexCoords).rgb ;
    result /= 5.0;
    
    FragColor = vec4(result, 1.0);
}
