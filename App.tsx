import React, { useState, useCallback, useRef, useEffect } from 'react';
import JSZip from 'jszip';
import { generateCharacterImage, removeImageBackground, generateCharacterVideo, suggestVideoPrompt } from './services/geminiService';
import { fileToBase64 } from './utils/imageUtils';
import { useLanguage } from './contexts/LanguageContext';

interface ImageState {
  file: File;
  preview: string;
}

const App: React.FC = () => {
  const { t, setLanguage, language } = useLanguage();

  const [originalImages, setOriginalImages] = useState<ImageState[]>([]);
  const [characterDescription, setCharacterDescription] = useState<string>('A person with light brown hair, wearing a white t-shirt.');
  const [scene, setScene] = useState<string>('On an outdoor court');
  const [action, setAction] = useState<string>('Playing basketball.');
  const [quality, setQuality] = useState<string>('high');
  const [aspectRatio, setAspectRatio] = useState<string>('1:1');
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

  // Auth State
  const [apiKey, setApiKey] = useState<string | null>(null);
  const [isLoginModalOpen, setIsLoginModalOpen] = useState(false);

  // State for Video Generation Modal
  const [isVideoModalOpen, setIsVideoModalOpen] = useState<boolean>(false);
  const [selectedImageForVideo, setSelectedImageForVideo] = useState<string | null>(null);
  const [videoPrompt, setVideoPrompt] = useState<string>('');
  const [isGeneratingVideo, setIsGeneratingVideo] = useState<boolean>(false);
  const [generatedVideoUrl, setGeneratedVideoUrl] = useState<string | null>(null);
  const [videoError, setVideoError] = useState<string | null>(null);
  const [videoLoadingMessage, setVideoLoadingMessage] = useState('');
  const [isSuggestingPrompt, setIsSuggestingPrompt] = useState<boolean>(false);
  
  // State for Image Zoom Modal
  const [zoomedImage, setZoomedImage] = useState<string | null>(null);

  useEffect(() => {
    const savedKey = localStorage.getItem('gemini-api-key');
    if (savedKey) {
      setApiKey(savedKey);
    }
  }, []);


  const loadingMessages = [
    t('videoLoading.message1'),
    t('videoLoading.message2'),
    t('videoLoading.message3'),
    t('videoLoading.message4'),
    t('videoLoading.message5'),
    t('videoLoading.message6'),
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
  }, [isGeneratingVideo, t]);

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
    if (!apiKey) {
      setError(t('errors.noApiKey'));
      setIsLoginModalOpen(true);
      return;
    }
    if (originalImages.length === 0) {
      setError(t('errors.noImage'));
      return;
    }
    if (!characterDescription.trim()) {
      setError(t('errors.noDescription'));
      return;
    }
    if (!scene.trim()) {
      setError(t('errors.noScene'));
      return;
    }
     if (!action.trim()) {
      setError(t('errors.noAction'));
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
            const removedBgSrc = await removeImageBackground(apiKey, { base64: originalBase64, mimeType: img.file.type });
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
            variationPromises.push(generateCharacterImage(apiKey, imagePayloads, characterDescription, scene, action, quality, effectiveReferenceStrength, aspectRatio));
        }
        generationPromises.push(Promise.all(variationPromises));
      }

      const results = await Promise.all(generationPromises);
      const successfulImageGroups = results.map(group =>
        group.filter((img): img is string => img !== null)
      ).filter(group => group.length > 0);
      
      if (successfulImageGroups.length === 0) {
        setError(t('errors.generationFailed'));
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
      setError(err instanceof Error ? err.message : t('errors.unknownGeneration'));
    } finally {
      setIsLoading(false);
    }
  }, [originalImages, characterDescription, scene, action, quality, referenceStrength, isReferenceInfluenceEnabled, isBackgroundRemovalEnabled, numVariations, aspectRatio, t, apiKey]);

  const handleSelectFavorite = (groupIndex: number, imageIndex: number) => {
    setSelectedFavorites(prev => ({
        ...prev,
        [groupIndex]: imageIndex,
    }));
  };
  
  const handleCreateVariations = async (baseImageSrc: string) => {
      if (!apiKey) {
        setError(t('errors.noApiKey'));
        setIsLoginModalOpen(true);
        return;
      }
      setIsLoading(true);
      setError(null);

      try {
        const base64Data = baseImageSrc.split(',')[1];
        const mimeType = baseImageSrc.match(/:(.*?);/)?.[1] || 'image/png';
        
        const imagePayload = { base64: base64Data, mimeType: mimeType };
        
        const effectiveReferenceStrength = isReferenceInfluenceEnabled ? referenceStrength : 0;
        
        const variationPromises = [];
        for (let j = 0; j < numVariations; j++) {
            variationPromises.push(generateCharacterImage(apiKey, [imagePayload], characterDescription, scene, action, quality, effectiveReferenceStrength, aspectRatio));
        }

        const newVariations = await Promise.all(variationPromises);
        const successfulVariations = newVariations.filter((img): img is string => img !== null);

        if (successfulVariations.length > 0) {
          setGeneratedImages(prev => [...prev, successfulVariations]);
          // Select the first image of the new group by default
          setSelectedFavorites(prev => ({
            ...prev,
            [generatedImages.length]: 0
          }));
        } else {
          setError(t('errors.variationFailed'));
        }

      } catch (err) {
        console.error("Error creating variations:", err);
        setError(err instanceof Error ? err.message : t('errors.unknownVariation'));
      } finally {
        setIsLoading(false);
      }
    };
    
  const handleLogout = () => {
    setApiKey(null);
    localStorage.removeItem('gemini-api-key');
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
    setScene('On an outdoor court');
    setAction('Playing basketball.');
    setGeneratedImages([]);
    setSelectedFavorites({});
    setError(null);
    setIsLoading(false);
    setIsZipping(false);
    setQuality('high');
    setAspectRatio('1:1');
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
        setError(t('errors.zipFailed'));
    } finally {
        setIsZipping(false);
    }
  };
  
  const handleImageClickForVideo = (imageSrc: string) => {
    if (!apiKey) {
      setError(t('errors.noApiKey'));
      setIsLoginModalOpen(true);
      return;
    }
    setSelectedImageForVideo(imageSrc);
    setIsVideoModalOpen(true);
  };
  
  const handleGenerateVideo = async () => {
    if (!apiKey) {
        setVideoError(t('errors.noApiKey'));
        return;
    }
    if (!selectedImageForVideo || !videoPrompt.trim()) {
        setVideoError(t('errors.noVideoPrompt'));
        return;
    }
    setIsGeneratingVideo(true);
    setVideoError(null);
    setGeneratedVideoUrl(null);

    try {
        const base64Data = selectedImageForVideo.split(',')[1];
        const mimeType = selectedImageForVideo.match(/:(.*?);/)?.[1] || 'image/png';
        
        const videoUri = await generateCharacterVideo(
            apiKey,
            { base64: base64Data, mimeType: mimeType },
            videoPrompt
        );
        
        if (videoUri) {
            const response = await fetch(`${videoUri}&key=${apiKey}`);
            if (!response.ok) {
                throw new Error(`Failed to fetch video. Status: ${response.status}`);
            }
            const videoBlob = await response.blob();
            const videoObjectURL = URL.createObjectURL(videoBlob);
            setGeneratedVideoUrl(videoObjectURL);
        } else {
            throw new Error(t('errors.videoGenFailedUrl'));
        }

    } catch (err) {
        console.error(err);
        setVideoError(err instanceof Error ? err.message : t('errors.unknownVideoGen'));
    } finally {
        setIsGeneratingVideo(false);
    }
  };
  
  const handleSuggestPrompt = async () => {
    if (!apiKey || !selectedImageForVideo) return;

    setIsSuggestingPrompt(true);
    setVideoError(null);
    setVideoPrompt(''); // Clear previous prompt

    try {
        const base64Data = selectedImageForVideo.split(',')[1];
        const mimeType = selectedImageForVideo.match(/:(.*?);/)?.[1] || 'image/png';
        
        const suggestion = await suggestVideoPrompt(apiKey, { base64: base64Data, mimeType: mimeType });
        
        if (suggestion) {
            setVideoPrompt(suggestion);
        } else {
            setVideoError(t('errors.promptSuggestionFailed'));
        }

    } catch (err) {
        console.error("Error suggesting prompt:", err);
        setVideoError(err instanceof Error ? err.message : t('errors.unknownPromptSuggestion'));
    } finally {
        setIsSuggestingPrompt(false);
    }
  };

  const isFormIncomplete = !apiKey || originalImages.length === 0 || !characterDescription.trim() || !scene.trim() || !action.trim();

  const LoginModal = () => {
    const [tempKey, setTempKey] = useState("");

    const handleSave = () => {
        if (tempKey.trim()) {
            setApiKey(tempKey.trim());
            localStorage.setItem('gemini-api-key', tempKey.trim());
            setIsLoginModalOpen(false);
            setError(null); // Clear any "please log in" error
        }
    };
    
    return (
        <div className="fixed inset-0 bg-black bg-opacity-80 flex items-center justify-center z-50 p-4" aria-modal="true" role="dialog">
            <div className="bg-gray-800 rounded-2xl shadow-xl w-full max-w-md border border-gray-700">
                <header className="flex justify-between items-center p-4 border-b border-gray-700">
                    <h2 className="text-xl font-bold text-emerald-400">{t('loginModal.title')}</h2>
                    <button onClick={() => setIsLoginModalOpen(false)} className="text-gray-400 hover:text-white" aria-label={t('videoModal.closeAria')}>
                       <svg xmlns="http://www.w3.org/2000/svg" className="h-6 w-6" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M6 18L18 6M6 6l12 12" /></svg>
                    </button>
                </header>
                <div className="p-6 space-y-4">
                    <p className="text-gray-400">{t('loginModal.description')}</p>
                    <div>
                        <label htmlFor="api-key-input" className="sr-only">{t('loginModal.placeholder')}</label>
                        <input
                            id="api-key-input"
                            type="password"
                            value={tempKey}
                            onChange={(e) => setTempKey(e.target.value)}
                            placeholder={t('loginModal.placeholder')}
                            className="w-full bg-gray-700 border border-gray-600 rounded-lg p-3 focus:ring-2 focus:ring-emerald-500 focus:border-emerald-500"
                        />
                    </div>
                    <button 
                        onClick={handleSave}
                        className="w-full py-3 px-4 bg-gradient-to-r from-emerald-600 to-teal-600 text-white font-bold rounded-lg hover:from-emerald-700 hover:to-teal-700 focus:outline-none focus:ring-4 focus:ring-emerald-500 focus:ring-opacity-50 transition-all duration-300 disabled:opacity-50"
                        disabled={!tempKey.trim()}
                    >
                        {t('buttons.save')}
                    </button>
                </div>
            </div>
        </div>
    );
  };

  return (
    <div className="min-h-screen bg-gray-900 text-gray-200 font-sans p-4 sm:p-6 lg:p-8">
      <div className="max-w-7xl mx-auto relative">
        <div className="absolute top-0 right-0 z-10 flex items-center space-x-4">
            {apiKey ? (
                <button
                    onClick={handleLogout}
                    className="bg-gray-700 border border-gray-600 rounded-md py-2 px-4 text-gray-200 hover:bg-gray-600 transition-colors"
                >
                    {t('buttons.logout')}
                </button>
            ) : (
                <button
                    onClick={() => setIsLoginModalOpen(true)}
                    className="bg-emerald-600 border border-emerald-500 rounded-md py-2 px-4 text-white hover:bg-emerald-700 transition-colors"
                >
                    {t('buttons.login')}
                </button>
            )}

            <select 
                onChange={(e) => setLanguage(e.target.value as 'en' | 'vi')} 
                value={language} 
                className="bg-gray-700 border border-gray-600 rounded-md p-2 text-gray-200 focus:ring-2 focus:ring-emerald-500"
                aria-label={t('languageSelector.label')}
            >
                <option value="en">English</option>
                <option value="vi">Tiếng Việt</option>
            </select>
        </div>

        <header className="text-center mb-8">
          <h1 className="text-4xl sm:text-5xl font-bold text-transparent bg-clip-text bg-gradient-to-r from-emerald-400 to-teal-600">
            {t('header.title')}
          </h1>
          <p className="mt-2 text-lg text-gray-400">{t('header.subtitle')}</p>
        </header>

        <main className="grid grid-cols-1 lg:grid-cols-2 gap-8">
          {/* Input Form Section */}
          <div className="bg-gray-800 p-6 rounded-2xl shadow-lg border border-gray-700 flex flex-col gap-6">
            <div>
              <label 
                className="block text-lg font-semibold mb-2 text-emerald-300" 
                htmlFor="image-upload"
                data-tooltip={t('upload.tooltip')}
              >
                1. {t('upload.label')}
              </label>
              <div className="mt-2 flex flex-col justify-center items-center w-full p-4 border-2 border-dashed border-gray-600 rounded-lg hover:border-emerald-500 transition-colors duration-300">
                  <label htmlFor="image-upload" className="cursor-pointer text-gray-400 text-center">
                    <svg className="mx-auto h-12 w-12" stroke="currentColor" fill="none" viewBox="0 0 48 48" aria-hidden="true"><path d="M28 8H12a4 4 0 00-4 4v20m32-12v8m0 4v.01M28 8L36 16m0 0V28a4 4 0 01-4 4h-8m-8-8l4-4 4 4m6-6l4 4" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" /></svg>
                    <p>{t('upload.clickToUpload')}</p>
                    <p className="text-xs text-gray-500">{t('upload.multiSelect')}</p>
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
                      <img src={image.preview} alt={`${t('upload.altText')} ${index + 1}`} className="w-full h-full object-cover rounded-md" />
                      <button 
                        onClick={() => handleRemoveImage(index)}
                        className="absolute top-1 right-1 bg-black bg-opacity-60 text-white rounded-full p-1 leading-none text-xs opacity-0 group-hover:opacity-100 transition-opacity"
                        aria-label={`${t('upload.removeAria')} ${index + 1}`}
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
                      data-tooltip={t('backgroundRemoval.tooltip')}
                    >
                        {t('backgroundRemoval.label')}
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
                <p className="text-sm text-gray-400">{t('backgroundRemoval.description')}</p>
            </div>

            <div className="mt-2">
                <div className="flex justify-between items-center mb-2">
                    <label 
                      className="block text-lg font-semibold text-emerald-300"
                      data-tooltip={t('referenceInfluence.tooltip')}
                    >
                        {t('referenceInfluence.label')}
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
                            {t('referenceInfluence.strength')}: <span className="font-bold text-gray-200">{referenceStrength}%</span>
                        </label>
                        <input
                            id="reference-strength"
                            type="range"
                            min="0"
                            max="100"
                            value={referenceStrength}
                            onChange={(e) => setReferenceStrength(Number(e.target.value))}
                            className="w-full h-2 bg-gray-700 rounded-lg appearance-none cursor-pointer accent-emerald-500"
                            data-tooltip={t('referenceInfluence.strengthTooltip')}
                        />
                    </>
                )}
            </div>


            <div>
              <label 
                className="block text-lg font-semibold mb-2 text-emerald-300" 
                htmlFor="char-desc"
                data-tooltip={t('characterDescription.tooltip')}
              >
                2. {t('characterDescription.label')}
              </label>
              <textarea
                id="char-desc"
                rows={4}
                className="w-full bg-gray-700 border border-gray-600 rounded-lg p-3 focus:ring-2 focus:ring-emerald-500 focus:border-emerald-500 transition-colors duration-300"
                placeholder={t('characterDescription.placeholder')}
                value={characterDescription}
                onChange={(e) => setCharacterDescription(e.target.value)}
              />
            </div>

            <div>
              <label 
                className="block text-lg font-semibold mb-2 text-emerald-300" 
                htmlFor="scene"
                data-tooltip={t('scene.tooltip')}
              >
                3. {t('scene.label')}
              </label>
              <textarea
                id="scene"
                rows={3}
                className="w-full bg-gray-700 border border-gray-600 rounded-lg p-3 focus:ring-2 focus:ring-emerald-500 focus:border-emerald-500 transition-colors duration-300"
                placeholder={t('scene.placeholder')}
                value={scene}
                onChange={(e) => setScene(e.target.value)}
              />
            </div>
            
            <div>
              <label 
                className="block text-lg font-semibold mb-2 text-emerald-300" 
                htmlFor="action"
                data-tooltip={t('action.tooltip')}
              >
                4. {t('action.label')}
              </label>
              <textarea
                id="action"
                rows={2}
                className="w-full bg-gray-700 border border-gray-600 rounded-lg p-3 focus:ring-2 focus:ring-emerald-500 focus:border-emerald-500 transition-colors duration-300"
                placeholder={t('action.placeholder')}
                value={action}
                onChange={(e) => setAction(e.target.value)}
              />
            </div>

            <div>
              <label className="block text-lg font-semibold mb-2 text-emerald-300">
                5. {t('aspectRatio.label')}
              </label>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <label
                  htmlFor="aspect-ratio-1-1"
                  className={`p-3 rounded-lg border-2 cursor-pointer transition-all ${aspectRatio === '1:1' ? 'bg-emerald-600 border-emerald-500' : 'bg-gray-700 border-gray-600 hover:border-emerald-500'}`}
                >
                  <input type="radio" id="aspect-ratio-1-1" name="aspect-ratio" value="1:1" checked={aspectRatio === '1:1'} onChange={(e) => setAspectRatio(e.target.value)} className="sr-only"/>
                  <span className="font-semibold block text-center">{t('aspectRatio.square')}</span>
                </label>
                <label
                  htmlFor="aspect-ratio-9-16"
                  className={`p-3 rounded-lg border-2 cursor-pointer transition-all ${aspectRatio === '9:16' ? 'bg-emerald-600 border-emerald-500' : 'bg-gray-700 border-gray-600 hover:border-emerald-500'}`}
                >
                  <input type="radio" id="aspect-ratio-9-16" name="aspect-ratio" value="9:16" checked={aspectRatio === '9:16'} onChange={(e) => setAspectRatio(e.target.value)} className="sr-only"/>
                  <span className="font-semibold block text-center">{t('aspectRatio.portrait')}</span>
                </label>
                <label
                  htmlFor="aspect-ratio-16-9"
                  className={`p-3 rounded-lg border-2 cursor-pointer transition-all ${aspectRatio === '16:9' ? 'bg-emerald-600 border-emerald-500' : 'bg-gray-700 border-gray-600 hover:border-emerald-500'}`}
                >
                  <input type="radio" id="aspect-ratio-16-9" name="aspect-ratio" value="16:9" checked={aspectRatio === '16:9'} onChange={(e) => setAspectRatio(e.target.value)} className="sr-only"/>
                  <span className="font-semibold block text-center">{t('aspectRatio.landscape')}</span>
                </label>
              </div>
            </div>

            <div>
              <label className="block text-lg font-semibold mb-2 text-emerald-300">
                6. {t('quality.label')}
              </label>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <label 
                  htmlFor="quality-standard" 
                  className={`p-3 rounded-lg border-2 cursor-pointer transition-all ${quality === 'standard' ? 'bg-emerald-600 border-emerald-500' : 'bg-gray-700 border-gray-600 hover:border-emerald-500'}`}
                  data-tooltip={t('quality.standardTooltip')}
                >
                  <input type="radio" id="quality-standard" name="quality" value="standard" checked={quality === 'standard'} onChange={(e) => setQuality(e.target.value)} className="sr-only"/>
                  <span className="font-semibold block text-center">{t('quality.standard')}</span>
                  <span className="text-xs text-gray-400 block text-center">{t('quality.standardDesc')}</span>
                </label>
                <label 
                  htmlFor="quality-high" 
                  className={`p-3 rounded-lg border-2 cursor-pointer transition-all ${quality === 'high' ? 'bg-emerald-600 border-emerald-500' : 'bg-gray-700 border-gray-600 hover:border-emerald-500'}`}
                  data-tooltip={t('quality.highTooltip')}
                >
                  <input type="radio" id="quality-high" name="quality" value="high" checked={quality === 'high'} onChange={(e) => setQuality(e.target.value)} className="sr-only"/>
                  <span className="font-semibold block text-center">{t('quality.high')}</span>
                  <span className="text-xs text-gray-400 block text-center">{t('quality.highDesc')}</span>
                </label>
                <label 
                  htmlFor="quality-ultra" 
                  className={`p-3 rounded-lg border-2 cursor-pointer transition-all ${quality === 'ultra' ? 'bg-emerald-600 border-emerald-500' : 'bg-gray-700 border-gray-600 hover:border-emerald-500'}`}
                  data-tooltip={t('quality.ultraTooltip')}
                >
                  <input type="radio" id="quality-ultra" name="quality" value="ultra" checked={quality === 'ultra'} onChange={(e) => setQuality(e.target.value)} className="sr-only"/>
                  <span className="font-semibold block text-center">{t('quality.ultra')}</span>
                  <span className="text-xs text-gray-400 block text-center">{t('quality.ultraDesc')}</span>
                </label>
              </div>
            </div>
            
            <div>
              <label 
                className="block text-lg font-semibold mb-2 text-emerald-300"
                data-tooltip={t('variations.tooltip')}
              >
                7. {t('variations.label')}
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
                    <span>{t('variations.variation', { count: num })}</span>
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
                  {isLoading ? t('buttons.generating') : t('buttons.generate')}
                </button>
                <button
                  onClick={handleReset}
                  disabled={isLoading}
                  className="w-full sm:w-auto py-3 px-6 bg-gray-600 text-white font-bold rounded-lg hover:bg-gray-500 focus:outline-none focus:ring-4 focus:ring-gray-400 focus:ring-opacity-50 transition-colors duration-300 disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  {t('buttons.startOver')}
                </button>
            </div>
          </div>

          {/* Output Section */}
          <div className="bg-gray-800 p-6 rounded-2xl shadow-lg border border-gray-700 flex items-center justify-center min-h-[30rem] lg:min-h-0">
            {isLoading && (
              <div className="text-center">
                <div className="animate-spin rounded-full h-16 w-16 border-t-2 border-b-2 border-emerald-500 mx-auto"></div>
                <p className="mt-4 text-lg">{t('loading.generating')}</p>
                <p className="text-gray-400">{t('loading.takeAMoment')}</p>
              </div>
            )}
            {!isLoading && error && (
                <div className="text-center text-red-400 bg-red-900/50 p-4 rounded-lg">
                    <h3 className="font-bold text-lg">{t('errors.title')}</h3>
                    <p>{error}</p>
                </div>
            )}
            {!isLoading && !error && generatedImages.length === 0 && (
              <div className="text-center text-gray-500">
                <p>{t('output.placeholder')}</p>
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
                              {t('buttons.zipping')}
                          </>
                      ) : (
                          <>
                              <svg xmlns="http://www.w3.org/2000/svg" className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                                <path strokeLinecap="round" strokeLinejoin="round" d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4" />
                              </svg>
                              {t('buttons.downloadFavorites')}
                          </>
                      )}
                    </button>
                </div>
                <div className="space-y-6 w-full overflow-y-auto pr-2">
                    {generatedImages.map((group, groupIndex) => (
                      <div key={groupIndex} className="bg-gray-700/50 p-4 rounded-lg">
                        <h3 className="text-lg font-semibold mb-3 text-gray-300">{t('output.imageSet', { num: groupIndex + 1 })}</h3>
                        <div className={`grid gap-4 grid-cols-1 sm:grid-cols-2 lg:grid-cols-${group.length > 2 ? '3' : group.length}`}>
                          {group.map((src, imageIndex) => {
                            const isSelected = selectedFavorites[groupIndex] === imageIndex;
                            return (
                              <div key={imageIndex} 
                                   className={`group relative aspect-square rounded-lg overflow-hidden shadow-md cursor-pointer transition-all duration-300 ${isSelected ? 'ring-4 ring-emerald-500' : 'ring-2 ring-transparent hover:ring-emerald-600'}`}
                                   onClick={() => setZoomedImage(src)}
                              >
                                <img
                                  src={src}
                                  alt={`${t('output.altText')} ${groupIndex + 1} ${t('variations.variation', {count: imageIndex + 1})}`}
                                  className="w-full h-full object-cover"
                                />
                                <div className="absolute inset-0 bg-black bg-opacity-0 group-hover:bg-opacity-60 transition-all flex items-center justify-center opacity-0 group-hover:opacity-100 p-2 text-center">
                                    <div className="flex items-center space-x-2">
                                        <button 
                                            onClick={(e) => { e.stopPropagation(); handleSelectFavorite(groupIndex, imageIndex); }}
                                            className={`p-2 rounded-full transition-colors ${isSelected ? 'bg-emerald-500 text-white' : 'bg-black/50 text-white hover:bg-emerald-600'}`}
                                            aria-label={t('output.favoriteAria')}
                                            data-tooltip={t('output.favoriteTooltip')}
                                        >
                                            <svg xmlns="http://www.w3.org/2000/svg" className="h-5 w-5" viewBox="0 0 20 20" fill="currentColor"><path d="M9.049 2.927c.3-.921 1.603-.921 1.902 0l1.07 3.292a1 1 0 00.95.69h3.462c.969 0 1.371 1.24.588 1.81l-2.8 2.034a1 1 0 00-.364 1.118l1.07 3.292c.3.921-.755 1.688-1.54 1.118l-2.8-2.034a1 1 0 00-1.175 0l-2.8 2.034c-.784.57-1.838-.197-1.539-1.118l1.07-3.292a1 1 0 00-.364-1.118L2.98 8.72c-.783-.57-.38-1.81.588-1.81h3.461a1 1 0 00.951-.69l1.07-3.292z" /></svg>
                                        </button>
                                        <button 
                                            onClick={(e) => { e.stopPropagation(); handleCreateVariations(src); }}
                                            className="p-2 rounded-full bg-black/50 text-white hover:bg-teal-600 transition-colors"
                                            aria-label={t('output.varyAria')}
                                            data-tooltip={t('output.varyTooltip')}
                                        >
                                            <svg xmlns="http://www.w3.org/2000/svg" className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M5 3v4M3 5h4M6 17v4m-2-2h4m5-16l2.286 6.857L21 12l-5.714 2.143L13 21l-2.286-6.857L5 12l5.714-2.143L13 3z" /></svg>
                                        </button>
                                        <button 
                                            onClick={(e) => { e.stopPropagation(); handleImageClickForVideo(src); }}
                                            className="p-2 rounded-full bg-black/50 text-white hover:bg-sky-600 transition-colors"
                                            aria-label={t('output.createVideoAria')}
                                            data-tooltip={t('output.createVideoTooltip')}
                                        >
                                            <svg xmlns="http://www.w3.org/2000/svg" className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M15 10l4.553-2.276A1 1 0 0121 8.618v6.764a1 1 0 01-1.447.894L15 14M5 18h8a2 2 0 002-2V8a2 2 0 00-2-2H5a2 2 0 00-2 2v8a2 2 0 002 2z" /></svg>
                                        </button>
                                    </div>
                                </div>
                                <button
                                  onClick={(e) => { e.stopPropagation(); handleDownloadSingle(src, groupIndex, imageIndex); }}
                                  className="absolute bottom-2 right-2 bg-black bg-opacity-50 text-white rounded-full p-2 hover:bg-opacity-75 focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-offset-gray-800 focus:ring-white transition-all opacity-0 group-hover:opacity-100"
                                  aria-label={`${t('output.downloadAria')} ${groupIndex + 1} ${t('variations.variation', {count: imageIndex + 1})}`}
                                >
                                    <svg xmlns="http://www.w3.org/2000/svg" className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                                      <path strokeLinecap="round" strokeLinejoin="round" d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4" />
                                    </svg>
                                </button>
                                {isSelected && (
                                    <div className="absolute top-2 left-2 bg-emerald-500 text-white text-xs font-bold px-2 py-1 rounded-full pointer-events-none">
                                        {t('output.favoriteTag')}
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
        
        {isLoginModalOpen && <LoginModal />}

        {isVideoModalOpen && (
            <div className="fixed inset-0 bg-black bg-opacity-80 flex items-center justify-center z-50 p-4 transition-opacity duration-300" aria-modal="true" role="dialog">
                <div className="bg-gray-800 rounded-2xl shadow-xl w-full max-w-3xl max-h-[90vh] flex flex-col border border-gray-700">
                    <header className="flex justify-between items-center p-4 border-b border-gray-700 flex-shrink-0">
                        <h2 className="text-2xl font-bold text-transparent bg-clip-text bg-gradient-to-r from-emerald-400 to-teal-600">{t('videoModal.title')}</h2>
                        <button onClick={handleCloseVideoModal} className="text-gray-400 hover:text-white" aria-label={t('videoModal.closeAria')}>
                           <svg xmlns="http://www.w3.org/2000/svg" className="h-6 w-6" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M6 18L18 6M6 6l12 12" /></svg>
                        </button>
                    </header>
                    <div className="p-6 overflow-y-auto flex-grow">
                        {isGeneratingVideo ? (
                            <div className="text-center flex flex-col items-center justify-center h-full min-h-[400px]">
                                <div className="animate-spin rounded-full h-16 w-16 border-t-2 border-b-2 border-emerald-500"></div>
                                <p className="mt-6 text-xl text-gray-200">{t('videoModal.generating')}</p>
                                <p className="text-gray-400 mt-2 text-lg transition-opacity duration-500">{videoLoadingMessage}</p>
                            </div>
                        ) : generatedVideoUrl ? (
                            <div className="space-y-4">
                                <video src={generatedVideoUrl} controls autoPlay className="w-full rounded-lg bg-black" />
                                <a href={generatedVideoUrl} download="generated_video.mp4" className="w-full flex items-center justify-center py-3 px-4 bg-gradient-to-r from-emerald-600 to-teal-600 text-white font-bold rounded-lg hover:from-emerald-700 hover:to-teal-700 focus:outline-none focus:ring-4 focus:ring-emerald-500 focus:ring-opacity-50 transition-all duration-300 transform hover:scale-105">
                                    <svg xmlns="http://www.w3.org/2000/svg" className="h-5 w-5 mr-2" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4" /></svg>
                                    {t('buttons.downloadVideo')}
                                </a>
                            </div>
                        ) : (
                            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                                <div className="aspect-square bg-gray-700 rounded-lg overflow-hidden">
                                    {selectedImageForVideo && <img src={selectedImageForVideo} alt={t('videoModal.altText')} className="w-full h-full object-cover" />}
                                </div>
                                <div className="flex flex-col gap-4 justify-between">
                                    <div className="flex-grow flex flex-col">
                                        <div className="flex justify-between items-center mb-2">
                                            <label htmlFor="video-prompt" className="block text-lg font-semibold text-emerald-300">{t('videoModal.promptLabel')}</label>
                                            <button
                                                onClick={handleSuggestPrompt}
                                                disabled={isSuggestingPrompt}
                                                className="py-1 px-3 text-sm bg-gray-600 text-emerald-300 font-semibold rounded-lg hover:bg-gray-500 focus:outline-none focus:ring-2 focus:ring-gray-400 focus:ring-opacity-50 transition-colors duration-300 disabled:opacity-50 disabled:cursor-wait flex items-center gap-2"
                                                aria-label={t('videoModal.suggestAria')}
                                            >
                                                {isSuggestingPrompt ? (
                                                    <>
                                                        <svg className="animate-spin h-4 w-4 text-white" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24">
                                                            <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
                                                            <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
                                                        </svg>
                                                        <span>{t('buttons.suggesting')}</span>
                                                    </>
                                                ) : (
                                                    <>
                                                        <svg xmlns="http://www.w3.org/2000/svg" className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                                                          <path strokeLinecap="round" strokeLinejoin="round" d="M9.663 17h4.673M12 3v1m6.364 1.636l-.707.707M21 12h-1M4 12H3m3.343-5.657l-.707-.707m2.828 9.9a5 5 0 117.072 0l-.548.547A3.374 3.374 0 0014 18.469V19a2 2 0 11-4 0v-.531c0-.895-.356-1.754-.988-2.386l-.548-.547z" />
                                                        </svg>
                                                        <span>{t('buttons.suggest')}</span>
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
                                            placeholder={t('videoModal.promptPlaceholder')}
                                        />
                                    </div>
                                    {videoError && <p className="text-red-400 bg-red-900/50 p-3 rounded-md">{videoError}</p>}
                                    <button 
                                        onClick={handleGenerateVideo}
                                        disabled={!videoPrompt.trim() || isSuggestingPrompt}
                                        className="w-full py-3 px-4 bg-gradient-to-r from-emerald-600 to-teal-600 text-white font-bold rounded-lg hover:from-emerald-700 hover:to-teal-700 focus:outline-none focus:ring-4 focus:ring-emerald-500 focus:ring-opacity-50 transition-all duration-300 disabled:opacity-50 disabled:cursor-not-allowed transform hover:scale-105 disabled:transform-none"
                                    >
                                        {t('buttons.generateVideo')}
                                    </button>
                                </div>
                            </div>
                        )}
                    </div>
                </div>
            </div>
        )}

        {zoomedImage && (
            <div 
              className="fixed inset-0 bg-black bg-opacity-80 flex items-center justify-center z-50 p-4 transition-opacity duration-300" 
              onClick={() => setZoomedImage(null)}
              aria-modal="true"
              role="dialog"
            >
              <img 
                src={zoomedImage} 
                alt={t('zoomModal.altText')}
                className="max-w-full max-h-full object-contain rounded-lg shadow-2xl"
                onClick={(e) => e.stopPropagation()} // Prevent closing when clicking the image
              />
              <button onClick={() => setZoomedImage(null)} className="absolute top-4 right-4 text-white text-4xl" aria-label={t('zoomModal.closeAria')}>
                  &times;
              </button>
            </div>
        )}

      </div>
    </div>
  );
};

export default App;