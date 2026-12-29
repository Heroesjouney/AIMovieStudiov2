const local = (driver_id, display_name, supported_features, max_reference_images = 3) =>
  ({ driver_id, display_name, category: 'local', supported_features, max_reference_images });
const cloud = (driver_id, display_name, supported_features) =>
  ({ driver_id, display_name, category: 'cloud', supported_features, max_reference_images: 3 });

const imageEdit = ['image_to_image', 'multi_reference', 'multi_angle', 'storyboard'];
const cloudImage = ['text_to_image', 'image_to_image'];
const cloudVideo = ['text_to_video', 'image_to_video', 'first_last_frame', 'camera_control', 'negative_prompt'];

// What the studio lists when every key is set, as in backend/core/drivers/__init__.py.
const studioDrivers = {
  image: [
    local('qwen_image', 'Qwen Image (ComfyUI)', ['text_to_image'], 0),
    local('z_image', 'Z-Image (ComfyUI)', ['text_to_image'], 0),
    local('krea2', 'Krea 2 (ComfyUI)', ['text_to_image'], 0),
    local('flux2', 'Flux 2 (ComfyUI)', ['text_to_image'], 0),
    local('qwen_image_edit', 'Qwen Image Edit (ComfyUI)', imageEdit),
    local('qwen_multiangle', 'Qwen Multiangle (ComfyUI)', imageEdit),
    local('flux2_kontext', 'Flux 2 Kontext (ComfyUI)', imageEdit),
    cloud('fal_nano_banana', 'Nano Banana (Fal.ai)', cloudImage),
    cloud('fal_krea', 'Krea (Fal.ai)', cloudImage),
    cloud('fal_flux_dev', 'Flux Dev (Fal.ai)', cloudImage),
    cloud('fal_flux_2', 'Flux 2 (Fal.ai)', cloudImage),
    cloud('replicate_metaai', 'MetaAI (Replicate)', cloudImage),
    cloud('replicate_flux_schnell', 'Flux Schnell (Replicate)', cloudImage),
    cloud('replicate_sd_xl', 'SDXL (Replicate)', cloudImage),
  ],
  video: [
    local('ltx_video_2_3', 'LTX Video 2.3 (ComfyUI)', ['text_to_video', 'image_to_video', 'first_last_frame',
      'image_audio_to_video', 'prompt_enhance', 'camera_control'], 1),
    local('wan_video', 'Wan Video (ComfyUI)', cloudVideo),
    local('minimax_h3', 'MiniMax H3 (ComfyUI)', ['text_to_video', 'image_to_video', 'reference_to_video',
      'first_last_frame', 'audio_lock', 'motion_lock', 'camera_control'], 9),
    cloud('fal_seedance', 'Seedance v1 (Fal.ai)', cloudVideo),
    cloud('fal_seedance_2', 'Seedance 2 (Fal.ai)', cloudVideo),
    cloud('fal_seedance_2_5', 'Seedance 2.5 (Fal.ai)', cloudVideo),
    cloud('fal_minimax_h3', 'Minimax H3 (Fal.ai)', ['text_to_video', 'image_to_video', 'negative_prompt']),
  ],
  audio: [
    local('fish_speech', 'Fish Speech', ['tts', 'voice_cloning']),
    local('comfy_audio', 'MiniMax Music 3 (ComfyUI)', ['music']),
    local('chatterbox_tts', 'Chatterbox TTS (ComfyUI)', ['tts', 'voice_cloning']),
    local('hunyuan_foley', 'HunyuanVideo Foley (ComfyUI)', ['foley']),
    cloud('fal_music', 'MiniMax Music 3 (Fal)', ['music']),
    cloud('fal_foley', 'HunyuanVideo Foley (Fal)', ['foley']),
    cloud('fal_elevenlabs', 'ElevenLabs v3 (Fal)', ['tts']),
    cloud('fal_chatterbox_hd', 'Chatterbox HD (Fal)', ['tts', 'voice_cloning']),
    cloud('fal_chatterbox', 'Chatterbox OSS (Fal)', ['tts', 'voice_cloning']),
    cloud('replicate_foley', 'HunyuanVideo Foley (Replicate)', ['foley']),
  ],
};

// A loader as ComfyUI describes it. The newer form names its choices in the second element.
const loader = (inputs, newer = false) => ({ input: { required: Object.fromEntries(Object.entries(inputs)
  .map(([input, names]) => [input, newer ? ['COMBO', { options: names }] : [names, {}]])) } });

const starterLoaders = {
  UNETLoader: loader({ unet_name: ['z_image_turbo_bf16.safetensors'] }),
  CLIPLoader: loader({ clip_name: ['qwen_3_4b.safetensors'] }, true),
  VAELoader: loader({ vae_name: ['ae.safetensors'] }),
};

module.exports = { loader, starterLoaders, studioDrivers };
