import React, { createContext, useState, useContext, ReactNode, useEffect } from 'react';

type Language = 'en' | 'vi';

interface LanguageContextType {
  language: Language;
  setLanguage: (language: Language) => void;
  t: (key: string, replacements?: Record<string, string | number>) => string;
}

const LanguageContext = createContext<LanguageContextType | undefined>(undefined);

export const LanguageProvider: React.FC<{ children: ReactNode }> = ({ children }) => {
  const [language, setLanguage] = useState<Language>('en');
  const [translations, setTranslations] = useState<Record<Language, any> | null>(null);

  useEffect(() => {
    const loadTranslations = async () => {
      try {
        const [enResponse, viResponse] = await Promise.all([
          fetch('./locales/en.json'),
          fetch('./locales/vi.json')
        ]);
        if (!enResponse.ok || !viResponse.ok) {
            throw new Error('Failed to fetch translation files.');
        }
        const enData = await enResponse.json();
        const viData = await viResponse.json();
        setTranslations({
          en: enData,
          vi: viData,
        });
      } catch (error) {
        console.error('Error loading translations:', error);
        // Set empty translations on error to prevent app crash and show keys
        setTranslations({ en: {}, vi: {} });
      }
    };
    loadTranslations();
  }, []);


  const t = (key: string, replacements: Record<string, string | number> = {}): string => {
    // Return the key itself if translations are not loaded yet
    if (!translations) {
      return key;
    }

    const keys = key.split('.');
    
    // Function to get translation from a language object
    const getTranslation = (langObj: any) => {
      let result = langObj;
      for (const k of keys) {
        result = result?.[k];
        if (result === undefined) return undefined;
      }
      return result;
    }

    let translatedString = getTranslation(translations[language]);

    // Fallback to English if translation is missing
    if (translatedString === undefined) {
      translatedString = getTranslation(translations['en']);
    }

    // If still not found, return the key itself
    if (translatedString === undefined) {
      return key;
    }
    
    // Handle replacements (e.g., for pluralization or variables)
    if (typeof translatedString === 'string') {
        // Simple variable replacement
        Object.keys(replacements).forEach(placeholder => {
          if (placeholder !== 'count') { // Avoid replacing 'count' directly in simple strings
            translatedString = translatedString.replace(`{${placeholder}}`, String(replacements[placeholder]));
          }
        });
        
        // Basic pluralization for English and adaptable for Vietnamese
        if (replacements.count !== undefined) {
          const count = replacements.count;
          const pluralRegex = /{count, plural, one {(.*)} other {(.*)}}/;
          const match = translatedString.match(pluralRegex);
          if (match) {
            translatedString = count === 1 ? match[1] : match[2];
            translatedString = translatedString.replace('#', String(count));
          }
        }
    }


    return translatedString || key;
  };
  
  // Render children immediately, t() will return keys until translations are loaded.
  return (
    <LanguageContext.Provider value={{ language, setLanguage, t }}>
      {children}
    </LanguageContext.Provider>
  );
};

export const useLanguage = (): LanguageContextType => {
  const context = useContext(LanguageContext);
  if (!context) {
    throw new Error('useLanguage must be used within a LanguageProvider');
  }
  return context;
};
