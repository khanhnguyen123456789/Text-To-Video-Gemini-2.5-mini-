import React, { useState, useCallback, useRef, useEffect } from 'react';
import JSZip from 'jszip';
import { generateCharacterImage, removeImageBackground, generateCharacterVideo, suggestVideoPrompt } from './services/geminiService';
import { fileToBase64 } from './utils/imageUtils';

interface ImageState {
  file: File;
  preview: string;
}

const App: React.FC = () => {
  const [originalImages, setOriginalImages] = useState<ImageState[]>([]);
  const [characterDescription, setCharacterDescription] = useState<string>('A person with light brown hair, wearing a white t-shirt.');
  const [contextAction, setContextAction] = useState<string>('Playing basketball on an outdoor court.');
  const [quality, setQuality] = useState<string>('high');
  const [isBackgroundRemovalEnabled, setIsBackgroundRemovalEnabled] = useState<boolean>(false);
  const [referenceStrength, setReferenceStrength] = useState<number>(100);
  const [isReferenceInfluenceEnabled, setIsReferenceInfluenceEnabled] = useState<boolean>(true);
  const [numVariations, setNumVariations] = useState<number>(1);
  const [generatedImages, setGeneratedImages] = useState<string[][]>([]);
  const [selectedFavorites, setSelectedFavorites] = useState<Record<number, number>>({});
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [isZipping, setIsZipping] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // State for Video Generation Modal
  const [isVideoModalOpen, setIsVideoModalOpen] = useState<boolean>(false);
  const [selectedImageForVideo, setSelectedImageForVideo] = useState<string | null>(null);
  const [videoPrompt, setVideoPrompt] = useState<string>('');
  const [isGeneratingVideo, setIsGeneratingVideo] = useState<boolean>(false);
  const [generatedVideoUrl, setGeneratedVideoUrl] = useState<string | null>(null);
  const [videoError, setVideoError] = useState<string | null>(null);
  const [videoLoadingMessage, setVideoLoadingMessage] = useState('');
  const [isSuggestingPrompt, setIsSuggestingPrompt] = useState<boolean>(false);


  const loadingMessages = [
    "Warming up the video engine...",
    "Directing your scene...",
    "Rendering the first frames...",
    "Adding special effects...",
    "Polishing the final cut...",
    "This can take a few minutes, hang tight!",
  ];

  useEffect(() => {
    let intervalId: number;
    if (isGeneratingVideo) {
      let messageIndex = 0;
      setVideoLoadingMessage(loadingMessages[messageIndex]);
      intervalId = window.setInterval(() => {
        messageIndex = (messageIndex + 1) % loadingMessages.length;
        setVideoLoadingMessage(loadingMessages[messageIndex]);
      }, 4000); // Change message every 4 seconds
    }

    return () => {
      if (intervalId) {
        clearInterval(intervalId);
      }
    };
  }, [isGeneratingVideo]);

  const handleImageChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const files = event.target.files;
    if (files) {
      const newImages: ImageState[] = [];
      Array.from(files).forEach(file => {
        if (file.type.startsWith('image/')) {
          newImages.push({
            file,
            preview: URL.createObjectURL(file),
          });
        }
      });
      setOriginalImages(prev => [...prev, ...newImages]);
      setError(null);
    }
  };
  
  const handleRemoveImage = (indexToRemove: number) => {
    setOriginalImages(prev => prev.filter((_, index) => index !== indexToRemove));
  };

  const handleGenerateClick = useCallback(async () => {
    if (originalImages.length === 0) {
      setError('Please provide at least one original image.');
      return;
    }
    if (!characterDescription.trim()) {
      setError('Please provide a character description.');
      return;
    }
    if (!contextAction.trim()) {
      setError('Please provide a context or action.');
      return;
    }

    setIsLoading(true);
    setError(null);
    setGeneratedImages([]);
    setSelectedFavorites({});

    try {
      let imagePayloads;

      if (isBackgroundRemovalEnabled && originalImages.length > 0) {
        imagePayloads = await Promise.all(
          originalImages.map(async (img) => {
            const originalBase64 = await fileToBase64(img.file);
            const removedBgSrc = await removeImageBackground({ base64: originalBase64, mimeType: img.file.type });
            if (removedBgSrc) {
              const newBase64 = removedBgSrc.split(',')[1];
              const newMimeType = removedBgSrc.match(/:(.*?);/)?.[1] || 'image/png';
              return { base64: newBase64, mimeType: newMimeType };
            }
            console.warn('Background removal failed for an image, using original.');
            return { base64: originalBase64, mimeType: img.file.type };
          })
        );
      } else {
        imagePayloads = await Promise.all(
          originalImages.map(async (img) => ({
            base64: await fileToBase64(img.file),
            mimeType: img.file.type,
          }))
        );
      }
      
      const imageCount = 3; // Generate 3 base conceptual images
      const effectiveReferenceStrength = isReferenceInfluenceEnabled ? referenceStrength : 0;
      const generationPromises = [];

      for (let i = 0; i < imageCount; i++) {
        const variationPromises = [];
        for (let j = 0; j < numVariations; j++) {
            variationPromises.push(generateCharacterImage(imagePayloads, characterDescription, contextAction, quality, effectiveReferenceStrength));
        }
        generationPromises.push(Promise.all(variationPromises));
      }

      const results = await Promise.all(generationPromises);
      const successfulImageGroups = results.map(group =>
        group.filter((img): img is string => img !== null)
      ).filter(group => group.length > 0);
      
      if (successfulImageGroups.length === 0) {
        setError('Failed to generate any images. The model might be unable to process this request. Please try a different prompt or image.');
      } else {
        setGeneratedImages(successfulImageGroups);
        const initialFavorites: Record<number, number> = {};
        successfulImageGroups.forEach((_, groupIndex) => {
            initialFavorites[groupIndex] = 0;
        });
        setSelectedFavorites(initialFavorites);
      }

    } catch (err) {
      console.error(err);
      setError(err instanceof Error ? err.message : 'An unknown error occurred during image generation.');
    } finally {
      setIsLoading(false);
    }
  }, [originalImages, characterDescription, contextAction, quality, referenceStrength, isReferenceInfluenceEnabled, isBackgroundRemovalEnabled, numVariations]);

  const handleSelectFavorite = (groupIndex: number, imageIndex: number) => {
    setSelectedFavorites(prev => ({
        ...prev,
        [groupIndex]: imageIndex,
    }));
  };

  const handleCloseVideoModal = () => {
    setIsVideoModalOpen(false);
    setSelectedImageForVideo(null);
    setVideoPrompt('');
    setIsGeneratingVideo(false);
    if (generatedVideoUrl) {
        URL.revokeObjectURL(generatedVideoUrl);
    }
    setGeneratedVideoUrl(null);
    setVideoError(null);
  };

  const handleReset = () => {
    setOriginalImages([]);
    setCharacterDescription('A person with light brown hair, wearing a white t-shirt.');
    setContextAction('Playing basketball on an outdoor court.');
    setGeneratedImages([]);
    setSelectedFavorites({});
    setError(null);
    setIsLoading(false);
    setIsZipping(false);
    setQuality('high');
    setReferenceStrength(100);
    setIsReferenceInfluenceEnabled(true);
    setIsBackgroundRemovalEnabled(false);
    setNumVariations(1);
    if(fileInputRef.current) {
        fileInputRef.current.value = "";
    }
    handleCloseVideoModal();
  }

  const handleDownloadSingle = (imageSrc: string, groupIndex: number, imageIndex: number) => {
    const link = document.createElement('a');
    link.href = imageSrc;
    const fileExtension = imageSrc.split(';')[0].split('/')[1] || 'png';
    link.download = `generated_image_set_${groupIndex + 1}_variation_${imageIndex + 1}.${fileExtension}`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const handleDownloadAll = async () => {
    const imagesToDownload = generatedImages.map((group, groupIndex) => {
      const selectedImageIndex = selectedFavorites[groupIndex];
      return group[selectedImageIndex ?? 0];
    }).filter(Boolean);

    if (imagesToDownload.length === 0) return;
    
    setIsZipping(true);
    setError(null);
    try {
        const zip = new JSZip();
        imagesToDownload.forEach((imageSrc, i) => {
            const base64Data = imageSrc.split(',')[1];
            const mimeType = imageSrc.match(/:(.*?);/)?.[1] || 'image/png';
            const fileExtension = mimeType.split('/')[1] || 'png';
            zip.file(`favorite_image_${i + 1}.${fileExtension}`, base64Data, { base64: true });
        });
        const content = await zip.generateAsync({ type: 'blob' });
        const link = document.createElement('a');
        link.href = URL.createObjectURL(content);
        link.download = 'generated_favorite_images.zip';
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        URL.revokeObjectURL(link.href);
    } catch (err) {
        console.error("Error creating zip file:", err);
        setError("Failed to create zip file for download.");
    } finally {
        setIsZipping(false);
    }
  };
  
  const handleImageClickForVideo = (imageSrc: string) => {
    setSelectedImageForVideo(imageSrc);
    setIsVideoModalOpen(true);
  };
  
  const handleGenerateVideo = async () => {
    if (!selectedImageForVideo || !videoPrompt.trim()) {
        setVideoError('Please provide a prompt for the video.');
        return;
    }
    setIsGeneratingVideo(true);
    setVideoError(null);
    setGeneratedVideoUrl(null);

    try {
        const base64Data = selectedImageForVideo.split(',')[1];
        const mimeType = selectedImageForVideo.match(/:(.*?);/)?.[1] || 'image/png';
        
        const videoUri = await generateCharacterVideo(
            { base64: base64Data, mimeType: mimeType },
            videoPrompt
        );
        
        if (videoUri && process.env.API_KEY) {
            const response = await fetch(`${videoUri}&key=${process.env.API_KEY}`);
            if (!response.ok) {
                throw new Error(`Failed to fetch video. Status: ${response.status}`);
            }
            const videoBlob = await response.blob();
            const videoObjectURL = URL.createObjectURL(videoBlob);
            setGeneratedVideoUrl(videoObjectURL);
        } else if (!process.env.API_KEY) {
             throw new Error("API Key is not available to download the video.");
        } else {
            throw new Error('Video generation failed to return a valid URL.');
        }

    } catch (err) {
        console.error(err);
        setVideoError(err instanceof Error ? err.message : 'An unknown error occurred during video generation.');
    } finally {
        setIsGeneratingVideo(false);
    }
  };
  
  const handleSuggestPrompt = async () => {
    if (!selectedImageForVideo) return;

    setIsSuggestingPrompt(true);
    setVideoError(null);
    setVideoPrompt(''); // Clear previous prompt

    try {
        const base64Data = selectedImageForVideo.split(',')[1];
        const mimeType = selectedImageForVideo.match(/:(.*?);/)?.[1] || 'image/png';
        
        const suggestion = await suggestVideoPrompt({ base64: base64Data, mimeType: mimeType });
        
        if (suggestion) {
            setVideoPrompt(suggestion);
        } else {
            setVideoError('Could not generate a prompt suggestion. Please write one manually.');
        }

    } catch (err) {
        console.error("Error suggesting prompt:", err);
        setVideoError(err instanceof Error ? err.message : 'An unknown error occurred while suggesting a prompt.');
    } finally {
        setIsSuggestingPrompt(false);
    }
  };


  const isFormIncomplete = originalImages.length === 0 || !characterDescription.trim() || !contextAction.trim();

  return (
    <div className="min-h-screen bg-gray-900 text-gray-200 font-sans p-4 sm:p-6 lg:p-8">
      <div className="max-w-7xl mx-auto">
        <header className="text-center mb-8">
          <h1 className="text-4xl sm:text-5xl font-bold text-transparent bg-clip-text bg-gradient-to-r from-emerald-400 to-teal-600">
            Character Image Creator
          </h1>
          <p className="mt-2 text-lg text-gray-400">Bring your characters to life in any scene.</p>
        </header>

        <main className="grid grid-cols-1 lg:grid-cols-2 gap-8">
          {/* Input Form Section */}
          <div className="bg-gray-800 p-6 rounded-2xl shadow-lg border border-gray-700 flex flex-col gap-6">
            <div>
              <label 
                className="block text-lg font-semibold mb-2 text-emerald-300" 
                htmlFor="image-upload"
                data-tooltip="Upload one or more images of your character. The AI uses these to maintain facial consistency."
              >
                1. Upload Reference Image(s)
              </label>
              <div className="mt-2 flex flex-col justify-center items-center w-full p-4 border-2 border-dashed border-gray-600 rounded-lg hover:border-emerald-500 transition-colors duration-300">
                  <label htmlFor="image-upload" className="cursor-pointer text-gray-400 text-center">
                    <svg className="mx-auto h-12 w-12" stroke="currentColor" fill="none" viewBox="0 0 48 48" aria-hidden="true"><path d="M28 8H12a4 4 0 00-4 4v20m32-12v8m0 4v.01M28 8L36 16m0 0V28a4 4 0 01-4 4h-8m-8-8l4-4 4 4m6-6l4 4" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" /></svg>
                    <p>Click to upload</p>
                    <p className="text-xs text-gray-500">You can select multiple images</p>
                  </label>
                  <input
                    type="file"
                    id="image-upload"
                    ref={fileInputRef}
                    className="sr-only"
                    accept="image/*"
                    multiple
                    onChange={handleImageChange}
                  />
              </div>
               {originalImages.length > 0 && (
                <div className="mt-4 grid grid-cols-3 sm:grid-cols-4 md:grid-cols-5 gap-3">
                  {originalImages.map((image, index) => (
                    <div key={index} className="relative group aspect-square">
                      <img src={image.preview} alt={`Original character ${index + 1}`} className="w-full h-full object-cover rounded-md" />
                      <button 
                        onClick={() => handleRemoveImage(index)}
                        className="absolute top-1 right-1 bg-black bg-opacity-60 text-white rounded-full p-1 leading-none text-xs opacity-0 group-hover:opacity-100 transition-opacity"
                        aria-label={`Remove image ${index + 1}`}
                      >
                        &#x2715;
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
            
            <div className="mt-2">
                <div className="flex justify-between items-center mb-2">
                    <label 
                      className="block text-lg font-semibold text-emerald-300"
                      data-tooltip="If enabled, the AI will remove the background from your reference images before generation. This can improve results when placing the character in a new scene."
                    >
                        Background Removal
                    </label>
                    <label htmlFor="toggle-bg-removal" className="inline-flex relative items-center cursor-pointer">
                        <input 
                            type="checkbox" 
                            id="toggle-bg-removal" 
                            className="sr-only peer" 
                            checked={isBackgroundRemovalEnabled}
                            onChange={() => setIsBackgroundRemovalEnabled(!isBackgroundRemovalEnabled)}
                        />
                        <div className="w-11 h-6 bg-gray-600 rounded-full peer peer-focus:ring-4 peer-focus:ring-emerald-800 peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-0.5 after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-emerald-600"></div>
                    </label>
                </div>
                <p className="text-sm text-gray-400">Remove background from reference images before generation.</p>
            </div>

            <div className="mt-2">
                <div className="flex justify-between items-center mb-2">
                    <label 
                      className="block text-lg font-semibold text-emerald-300"
                      data-tooltip="Controls how strictly the AI must follow the facial features from the reference images. Disable this to give the AI full creative freedom."
                    >
                        Reference Influence
                    </label>
                    <label htmlFor="toggle-reference" className="inline-flex relative items-center cursor-pointer">
                        <input 
                            type="checkbox" 
                            id="toggle-reference" 
                            className="sr-only peer" 
                            checked={isReferenceInfluenceEnabled}
                            onChange={() => setIsReferenceInfluenceEnabled(!isReferenceInfluenceEnabled)}
                        />
                        <div className="w-11 h-6 bg-gray-600 rounded-full peer peer-focus:ring-4 peer-focus:ring-emerald-800 peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-0.5 after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-emerald-600"></div>
                    </label>
                </div>
                {isReferenceInfluenceEnabled && (
                    <>
                        <label htmlFor="reference-strength" className="block text-sm font-medium text-gray-400 mb-1">
                            Strength: <span className="font-bold text-gray-200">{referenceStrength}%</span>
                        </label>
                        <input
                            id="reference-strength"
                            type="range"
                            min="0"
                            max="100"
                            value={referenceStrength}
                            onChange={(e) => setReferenceStrength(Number(e.target.value))}
                            className="w-full h-2 bg-gray-700 rounded-lg appearance-none cursor-pointer accent-emerald-500"
                            data-tooltip="100%: Aims for an identical face. 50%: Strong resemblance with some artistic changes. 0%: Loose inspiration only."
                        />
                    </>
                )}
            </div>


            <div>
              <label 
                className="block text-lg font-semibold mb-2 text-emerald-300" 
                htmlFor="char-desc"
                data-tooltip="Describe the character's physical appearance, clothing, and other key visible features. E.g., 'A person with curly red hair, wearing a blue denim jacket'."
              >
                2. Character(s) Description
              </label>
              <textarea
                id="char-desc"
                rows={4}
                className="w-full bg-gray-700 border border-gray-600 rounded-lg p-3 focus:ring-2 focus:ring-emerald-500 focus:border-emerald-500 transition-colors duration-300"
                placeholder="e.g., Two friends, one wearing a red jacket, the other in blue jeans..."
                value={characterDescription}
                onChange={(e) => setCharacterDescription(e.target.value)}
              />
            </div>

            <div>
              <label 
                className="block text-lg font-semibold mb-2 text-emerald-300" 
                htmlFor="context-action"
                data-tooltip="Describe the environment, the background, and what the character is doing. E.g., 'Sitting on a park bench under a cherry blossom tree' or 'Running through a rainy, neon-lit city'."
              >
                3. Scene & Action
              </label>
              <textarea
                id="context-action"
                rows={4}
                className="w-full bg-gray-700 border border-gray-600 rounded-lg p-3 focus:ring-2 focus:ring-emerald-500 focus:border-emerald-500 transition-colors duration-300"
                placeholder="e.g., walking through a neon-lit city at night, playing guitar in a park..."
                value={contextAction}
                onChange={(e) => setContextAction(e.target.value)}
              />
            </div>

            <div>
              <label className="block text-lg font-semibold mb-2 text-emerald-300">
                4. Output Quality
              </label>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <label 
                  htmlFor="quality-standard" 
                  className={`p-3 rounded-lg border-2 cursor-pointer transition-all ${quality === 'standard' ? 'bg-emerald-600 border-emerald-500' : 'bg-gray-700 border-gray-600 hover:border-emerald-500'}`}
                  data-tooltip="Good for quick previews and general use. Fastest generation time."
                >
                  <input type="radio" id="quality-standard" name="quality" value="standard" checked={quality === 'standard'} onChange={(e) => setQuality(e.target.value)} className="sr-only"/>
                  <span className="font-semibold block text-center">Standard</span>
                  <span className="text-xs text-gray-400 block text-center">Good quality</span>
                </label>
                <label 
                  htmlFor="quality-high" 
                  className={`p-3 rounded-lg border-2 cursor-pointer transition-all ${quality === 'high' ? 'bg-emerald-600 border-emerald-500' : 'bg-gray-700 border-gray-600 hover:border-emerald-500'}`}
                  data-tooltip="Creates images with sharper details, suitable for 2K-4K displays. Good balance of quality and speed."
                >
                  <input type="radio" id="quality-high" name="quality" value="high" checked={quality === 'high'} onChange={(e) => setQuality(e.target.value)} className="sr-only"/>
                  <span className="font-semibold block text-center">2K - 4K (High)</span>
                  <span className="text-xs text-gray-400 block text-center">Sharper details</span>
                </label>
                <label 
                  htmlFor="quality-ultra" 
                  className={`p-3 rounded-lg border-2 cursor-pointer transition-all ${quality === 'ultra' ? 'bg-emerald-600 border-emerald-500' : 'bg-gray-700 border-gray-600 hover:border-emerald-500'}`}
                  data-tooltip="Aims for photorealistic, 8K+ quality with extremely fine details. This may take longer to generate."
                >
                  <input type="radio" id="quality-ultra" name="quality" value="ultra" checked={quality === 'ultra'} onChange={(e) => setQuality(e.target.value)} className="sr-only"/>
                  <span className="font-semibold block text-center">8K (Ultra)</span>
                  <span className="text-xs text-gray-400 block text-center">Photorealistic</span>
                </label>
              </div>
            </div>
            
            <div>
              <label 
                className="block text-lg font-semibold mb-2 text-emerald-300"
                data-tooltip="Generate multiple versions for each image concept. This allows you to pick the best result from several options."
              >
                5. Variations Per Image
              </label>
              <div className="grid grid-cols-3 gap-3">
                {[1, 2, 3].map(num => (
                  <label 
                    key={num} 
                    className={`p-3 rounded-lg border-2 text-center font-semibold cursor-pointer transition-all ${numVariations === num ? 'bg-emerald-600 border-emerald-500' : 'bg-gray-700 border-gray-600 hover:border-emerald-500'}`}
                  >
                    <input
                      type="radio"
                      name="variations"
                      value={num}
                      checked={numVariations === num}
                      onChange={() => setNumVariations(num)}
                      className="sr-only"
                    />
                    <span>{num} Variation{num > 1 ? 's' : ''}</span>
                  </label>
                ))}
              </div>
            </div>

            <div className="flex flex-col sm:flex-row gap-4">
                 <button
                  onClick={handleGenerateClick}
                  disabled={isLoading || isFormIncomplete}
                  className="w-full py-3 px-4 bg-gradient-to-r from-emerald-600 to-teal-600 text-white font-bold rounded-lg hover:from-emerald-700 hover:to-teal-700 focus:outline-none focus:ring-4 focus:ring-emerald-500 focus:ring-opacity-50 transition-all duration-300 disabled:opacity-50 disabled:cursor-not-allowed transform hover:scale-105 disabled:transform-none flex-grow"
                >
                  {isLoading ? `Generating ${3 * numVariations} Images...` : 'Generate Images'}
                </button>
                <button
                  onClick={handleReset}
                  disabled={isLoading}
                  className="w-full sm:w-auto py-3 px-6 bg-gray-600 text-white font-bold rounded-lg hover:bg-gray-500 focus:outline-none focus:ring-4 focus:ring-gray-400 focus:ring-opacity-50 transition-colors duration-300 disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  Start Over
                </button>
            </div>
          </div>

          {/* Output Section */}
          <div className="bg-gray-800 p-6 rounded-2xl shadow-lg border border-gray-700 flex items-center justify-center min-h-[30rem] lg:min-h-0">
            {isLoading && (
              <div className="text-center">
                <div className="animate-spin rounded-full h-16 w-16 border-t-2 border-b-2 border-emerald-500 mx-auto"></div>
                <p className="mt-4 text-lg">Generating your images...</p>
                <p className="text-gray-400">This may take a moment.</p>
              </div>
            )}
            {!isLoading && error && (
                <div className="text-center text-red-400 bg-red-900/50 p-4 rounded-lg">
                    <h3 className="font-bold text-lg">Error</h3>
                    <p>{error}</p>
                </div>
            )}
            {!isLoading && !error && generatedImages.length === 0 && (
              <div className="text-center text-gray-500">
                <p>Generated images will appear here.</p>
              </div>
            )}
            {!isLoading && generatedImages.length > 0 && (
               <div className="w-full h-full flex flex-col">
                <div className="mb-4 flex justify-end">
                    <button
                      onClick={handleDownloadAll}
                      disabled={isZipping}
                      className="py-2 px-4 bg-teal-600 text-white font-semibold rounded-lg hover:bg-teal-700 focus:outline-none focus:ring-4 focus:ring-teal-500 focus:ring-opacity-50 transition-colors duration-300 disabled:opacity-50 disabled:cursor-wait flex items-center gap-2"
                    >
                      {isZipping ? (
                          <>
                              <svg className="animate-spin -ml-1 mr-2 h-5 w-5 text-white" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24">
                                  <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
                                  <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
                              </svg>
                              Zipping...
                          </>
                      ) : (
                          <>
                              <svg xmlns="http://www.w3.org/2000/svg" className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                                <path strokeLinecap="round" strokeLinejoin="round" d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4" />
                              </svg>
                              Download Favorites
                          </>
                      )}
                    </button>
                </div>
                <div className="space-y-6 w-full overflow-y-auto pr-2">
                    {generatedImages.map((group, groupIndex) => (
                      <div key={groupIndex} className="bg-gray-700/50 p-4 rounded-lg">
                        <h3 className="text-lg font-semibold mb-3 text-gray-300">Image Set {groupIndex + 1} - Select your favorite</h3>
                        <div className={`grid gap-4 grid-cols-1 sm:grid-cols-2 lg:grid-cols-${group.length > 2 ? '3' : group.length}`}>
                          {group.map((src, imageIndex) => {
                            const isSelected = selectedFavorites[groupIndex] === imageIndex;
                            return (
                              <div key={imageIndex} 
                                   className={`group relative aspect-square rounded-lg overflow-hidden shadow-md cursor-pointer transition-all duration-300 ${isSelected ? 'ring-4 ring-emerald-500' : 'ring-2 ring-transparent hover:ring-emerald-600'}`}
                                   onClick={() => handleSelectFavorite(groupIndex, imageIndex)}
                              >
                                <img
                                  src={src}
                                  alt={`Generated character scene ${groupIndex + 1} variation ${imageIndex + 1}`}
                                  className="w-full h-full object-cover"
                                />
                                <div className="absolute inset-0 bg-black bg-opacity-0 group-hover:bg-opacity-50 transition-all flex flex-col items-center justify-center opacity-0 group-hover:opacity-100 p-2 text-center">
                                    <button 
                                        onClick={(e) => { e.stopPropagation(); handleImageClickForVideo(src); }}
                                        className="text-white text-lg font-bold bg-black/50 px-3 py-1 rounded-md mb-2"
                                        aria-label={`Create video from image ${groupIndex + 1} variation ${imageIndex + 1}`}
                                    >
                                        Create Video
                                    </button>
                                </div>
                                <button
                                  onClick={(e) => { e.stopPropagation(); handleDownloadSingle(src, groupIndex, imageIndex); }}
                                  className="absolute bottom-2 right-2 bg-black bg-opacity-50 text-white rounded-full p-2 hover:bg-opacity-75 focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-offset-gray-800 focus:ring-white transition-all opacity-0 group-hover:opacity-100"
                                  aria-label={`Download image ${groupIndex + 1} variation ${imageIndex + 1}`}
                                >
                                    <svg xmlns="http://www.w3.org/2000/svg" className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                                      <path strokeLinecap="round" strokeLinejoin="round" d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4" />
                                    </svg>
                                </button>
                                {isSelected && (
                                    <div className="absolute top-2 left-2 bg-emerald-500 text-white text-xs font-bold px-2 py-1 rounded-full">
                                        Favorite
                                    </div>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    ))}
                </div>
              </div>
            )}
          </div>
        </main>

        {isVideoModalOpen && (
            <div className="fixed inset-0 bg-black bg-opacity-80 flex items-center justify-center z-50 p-4 transition-opacity duration-300" aria-modal="true" role="dialog">
                <div className="bg-gray-800 rounded-2xl shadow-xl w-full max-w-3xl max-h-[90vh] flex flex-col border border-gray-700">
                    <header className="flex justify-between items-center p-4 border-b border-gray-700 flex-shrink-0">
                        <h2 className="text-2xl font-bold text-transparent bg-clip-text bg-gradient-to-r from-emerald-400 to-teal-600">Create Video from Image</h2>
                        <button onClick={handleCloseVideoModal} className="text-gray-400 hover:text-white" aria-label="Close">
                           <svg xmlns="http://www.w3.org/2000/svg" className="h-6 w-6" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M6 18L18 6M6 6l12 12" /></svg>
                        </button>
                    </header>
                    <div className="p-6 overflow-y-auto flex-grow">
                        {isGeneratingVideo ? (
                            <div className="text-center flex flex-col items-center justify-center h-full min-h-[400px]">
                                <div className="animate-spin rounded-full h-16 w-16 border-t-2 border-b-2 border-emerald-500"></div>
                                <p className="mt-6 text-xl text-gray-200">Generating your video...</p>
                                <p className="text-gray-400 mt-2 text-lg transition-opacity duration-500">{videoLoadingMessage}</p>
                            </div>
                        ) : generatedVideoUrl ? (
                            <div className="space-y-4">
                                <video src={generatedVideoUrl} controls autoPlay className="w-full rounded-lg bg-black" />
                                <a href={generatedVideoUrl} download="generated_video.mp4" className="w-full flex items-center justify-center py-3 px-4 bg-gradient-to-r from-emerald-600 to-teal-600 text-white font-bold rounded-lg hover:from-emerald-700 hover:to-teal-700 focus:outline-none focus:ring-4 focus:ring-emerald-500 focus:ring-opacity-50 transition-all duration-300 transform hover:scale-105">
                                    <svg xmlns="http://www.w3.org/2000/svg" className="h-5 w-5 mr-2" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4" /></svg>
                                    Download Video
                                </a>
                            </div>
                        ) : (
                            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                                <div className="aspect-square bg-gray-700 rounded-lg overflow-hidden">
                                    {selectedImageForVideo && <img src={selectedImageForVideo} alt="Selected reference" className="w-full h-full object-cover" />}
                                </div>
                                <div className="flex flex-col gap-4 justify-between">
                                    <div className="flex-grow flex flex-col">
                                        <div className="flex justify-between items-center mb-2">
                                            <label htmlFor="video-prompt" className="block text-lg font-semibold text-emerald-300">Video Prompt</label>
                                            <button
                                                onClick={handleSuggestPrompt}
                                                disabled={isSuggestingPrompt}
                                                className="py-1 px-3 text-sm bg-gray-600 text-emerald-300 font-semibold rounded-lg hover:bg-gray-500 focus:outline-none focus:ring-2 focus:ring-gray-400 focus:ring-opacity-50 transition-colors duration-300 disabled:opacity-50 disabled:cursor-wait flex items-center gap-2"
                                                aria-label="Suggest a video prompt"
                                            >
                                                {isSuggestingPrompt ? (
                                                    <>
                                                        <svg className="animate-spin h-4 w-4 text-white" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24">
                                                            <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
                                                            <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
                                                        </svg>
                                                        <span>Suggesting...</span>
                                                    </>
                                                ) : (
                                                    <>
                                                        <svg xmlns="http://www.w3.org/2000/svg" className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                                                          <path strokeLinecap="round" strokeLinejoin="round" d="M9.663 17h4.673M12 3v1m6.364 1.636l-.707.707M21 12h-1M4 12H3m3.343-5.657l-.707-.707m2.828 9.9a5 5 0 117.072 0l-.548.547A3.374 3.374 0 0014 18.469V19a2 2 0 11-4 0v-.531c0-.895-.356-1.754-.988-2.386l-.548-.547z" />
                                                        </svg>
                                                        <span>Suggest</span>
                                                    </>
                                                )}
                                            </button>
                                        </div>
                                        <textarea 
                                            id="video-prompt" 
                                            rows={8}
                                            value={videoPrompt} 
                                            onChange={(e) => setVideoPrompt(e.target.value)} 
                                            className="w-full bg-gray-700 border border-gray-600 rounded-lg p-3 focus:ring-2 focus:ring-emerald-500 focus:border-emerald-500 transition-colors duration-300 flex-grow"
                                            placeholder="e.g., The person is now skateboarding through a futuristic city at sunset."
                                        />
                                    </div>
                                    {videoError && <p className="text-red-400 bg-red-900/50 p-3 rounded-md">{videoError}</p>}
                                    <button 
                                        onClick={handleGenerateVideo}
                                        disabled={!videoPrompt.trim() || isSuggestingPrompt}
                                        className="w-full py-3 px-4 bg-gradient-to-r from-emerald-600 to-teal-600 text-white font-bold rounded-lg hover:from-emerald-700 hover:to-teal-700 focus:outline-none focus:ring-4 focus:ring-emerald-500 focus:ring-opacity-50 transition-all duration-300 disabled:opacity-50 disabled:cursor-not-allowed transform hover:scale-105 disabled:transform-none"
                                    >
                                        Generate Video
                                    </button>
                                </div>
                            </div>
                        )}
                    </div>
                </div>
            </div>
        )}

        <footer className="text-center mt-8 py-4 border-t border-gray-700">
            <p className="text-gray-400">
                Join our Zalo group for support and updates: 
                <a 
                    href="https://zalo.me/g/oxntrv002" 
                    target="_blank" 
                    rel="noopener noreferrer"
                    className="text-emerald-400 hover:text-emerald-300 underline ml-2"
                >
                    https://zalo.me/g/oxntrv002
                </a>
            </p>
        </footer>
      </div>
    </div>
  );
};

export default App;
