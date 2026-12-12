#version 420 core
layout(location = 0) out vec4 exposureState;
uniform sampler2D measurement;
uniform sampler2D previousExposure;
uniform bool hasPrevious;
uniform vec2 evLimits;
uniform vec2 adaptationSeconds;
uniform float elapsed;
uniform float manualExposure;

void main() {
    vec4 meter = texelFetch(measurement, ivec2(0), 0);
    if (!(meter.a > 0.0 && meter.z > 0.0)) {
        // 状态的 R 始终是显示实际使用的倍率，A 只表示测光是否有效。
        exposureState = vec4(manualExposure, 0.0, 0.0, 0.0);
        return;
    }
    float targetEv = clamp(log2(meter.z), evLimits.x, evLimits.y);
    float appliedEv = targetEv;
    if (hasPrevious) {
        vec4 history = texelFetch(previousExposure, ivec2(0), 0);
        if (history.a > 0.0 && history.x > 0.0) {
            float oldEv = clamp(log2(history.x), evLimits.x, evLimits.y);
            // 曝光提高对应暗处适应，降低对应亮处适应。按秒计算指数反馈。
            float seconds = targetEv > oldEv ? adaptationSeconds.x : adaptationSeconds.y;
            float weight = seconds > 0.0 ? 1.0 - exp(-max(elapsed, 0.0) / seconds) : 1.0;
            appliedEv = mix(oldEv, targetEv, weight);
        }
    }
    exposureState = vec4(exp2(appliedEv), targetEv, meter.x, 1.0);
}
