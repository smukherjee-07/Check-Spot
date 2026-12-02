import { useState } from 'react';
import { parseSmartInput, type SmartInputRecognition } from './recognitionService';

export function useSmartInput() {
  const [recognition, setRecognition] = useState<SmartInputRecognition | null>(null);
  function inspect(text: string): SmartInputRecognition {
    const result = parseSmartInput(text, new Date());
    setRecognition(result.needsPreview ? result : null);
    return result;
  }
  return { recognition, setRecognition, inspect };
}
