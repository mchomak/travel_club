import React from 'react';
import { createRoot } from 'react-dom/client';
import '../src/app/globals.css';
import { TravelMaps } from '../src/components/trips/travel-maps';

createRoot(document.getElementById('root')!).render(<TravelMaps id="synthetic" dirty={false} version={1} />);
