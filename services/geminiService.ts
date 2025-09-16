import { GoogleGenAI, Modality } from "@google/genai";

const API_KEY = process.env.API_KEY;

if (!API_KEY) {
  throw new Error("API_KEY environment variable is not set.");
}

const ai = new GoogleGenAI({ apiKey: API_KEY });

interface ImageInput {
  base64: string;
  mimeType: string;
}

export const removeImageBackground = async (
  image: ImageInput
): Promise<string | null> => {
  try {
    const prompt = 'Remove the background of this image. The output image should have a transparent background.';

    const imagePart = {
      inlineData: {
        data: image.base64,
        mimeType: image.mimeType,
      },
    };

    const textPart = { text: prompt };

    const response = await ai.models.generateContent({
      model: 'nano-banana',
      contents: {
        parts: [imagePart, textPart],
      },
      config: {
        responseModalities: [Modality.IMAGE, Modality.TEXT],
      },
    });

    const imageResponsePart = response.candidates?.[0]?.content?.parts?.find(part => part.inlineData);
    
    if (imageResponsePart?.inlineData) {
      const base64ImageBytes = imageResponsePart.inlineData.data;
      const imageMimeType = imageResponsePart.inlineData.mimeType;
      // Should return PNG for transparency
      return `data:${imageMimeType};base64,${base64ImageBytes}`;
    }
    
    return null;
  } catch (error) {
    console.error("Error removing image background:", error);
    return null;
  }
};


export const generateCharacterImage = async (
  images: ImageInput[],
  description: string,
  context: string,
  quality: string,
  referenceStrength: number
): Promise<string | null> => {
  try {
    let qualityInstruction = '';
    switch (quality) {
      case 'high':
        qualityInstruction = ' The final image must be very high quality, with sharp details, suitable for a 2K or 4K display. Ensure there is no blurriness or pixelation.';
        break;
      case 'ultra':
        qualityInstruction = ' The final image must be ultra-high definition (8K+) and photorealistic, with extremely fine details and perfect clarity. It should be completely free of any digital artifacts, blurriness, or pixelation.';
        break;
      default: // 'standard' or any other value
        qualityInstruction = ' The final image should be good quality.';
        break;
    }
    
    let referenceInstruction = '';
    if (referenceStrength > 80) {
      referenceInstruction = 'It is critically important to perfectly preserve the facial features, expressions, and all details from the face in each corresponding reference image. Do not change the faces at all.';
    } else if (referenceStrength > 50) {
      referenceInstruction = 'Use the provided images as a strong inspiration for the characters\' faces. Maintain a very close resemblance, but minor artistic interpretations are acceptable.';
    } else if (referenceStrength > 20) {
      referenceInstruction = 'Use the provided images as a general reference for the characters\' appearance. The final faces should be recognizable but can have noticeable variations.';
    } else {
      referenceInstruction = 'Use the provided images only as a loose inspiration. You have creative freedom to significantly alter the facial features.';
    }


    // Construct the prompt with clear instructions
    const prompt = `${context}. The scene features character(s) with the following description: ${description}. Use all the provided images as references for the characters. ${referenceInstruction}${qualityInstruction}`;

    const imageParts = images.map(image => ({
      inlineData: {
        data: image.base64,
        mimeType: image.mimeType,
      },
    }));

    const textPart = {
      text: prompt,
    };

    const response = await ai.models.generateContent({
      model: 'nano-banana',
      contents: {
        parts: [...imageParts, textPart],
      },
      config: {
        responseModalities: [Modality.IMAGE, Modality.TEXT],
      },
    });
    
    // Find the image part in the response
    const imageResponsePart = response.candidates?.[0]?.content?.parts?.find(part => part.inlineData);

    if (imageResponsePart?.inlineData) {
      const base64ImageBytes = imageResponsePart.inlineData.data;
      const imageMimeType = imageResponsePart.inlineData.mimeType;
      return `data:${imageMimeType};base64,${base64ImageBytes}`;
    }

    // If no image is returned in the parts
    return null;

  } catch (error) {
    console.error("Error generating image with Gemini API:", error);
    return null;
  }
};

export const generateCharacterVideo = async (
  image: ImageInput,
  prompt: string
): Promise<string | null> => {
  try {
    let operation = await ai.models.generateVideos({
      model: 'veo-2.0-generate-001',
      prompt: prompt,
      image: {
        imageBytes: image.base64,
        mimeType: image.mimeType,
      },
      config: {
        numberOfVideos: 1
      }
    });

    // Poll for the result, waiting 10 seconds between checks
    while (!operation.done) {
      await new Promise(resolve => setTimeout(resolve, 10000));
      operation = await ai.operations.getVideosOperation({ operation: operation });
    }

    const downloadLink = operation.response?.generatedVideos?.[0]?.video?.uri;

    if (downloadLink) {
        // The component will append the API key to fetch the video
        return downloadLink;
    }

    return null;

  } catch (error) {
    console.error("Error generating video with Gemini API:", error);
    return null;
  }
};

export const suggestVideoPrompt = async (
  image: ImageInput
): Promise<string | null> => {
  try {
    const prompt = `Analyze this image and suggest a creative and concise video prompt (under 20 words) that describes an interesting action or scene that could follow from this image. The character in the image should be the main subject. For example: 'The character is now skateboarding through a futuristic city at sunset.' or 'A close-up of the character smiling as cherry blossoms fall around them.' Only return the prompt text itself, without any introductory phrases like "Here's a prompt:" or quotation marks.`;

    const imagePart = {
      inlineData: {
        data: image.base64,
        mimeType: image.mimeType,
      },
    };

    const textPart = { text: prompt };

    const response = await ai.models.generateContent({
      model: 'gemini-2.5-flash',
      contents: {
        parts: [imagePart, textPart],
      },
    });

    return response.text.trim();

  } catch (error) {
    console.error("Error suggesting video prompt:", error);
    return null;
  }
};