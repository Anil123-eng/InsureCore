'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import type { Product } from '@insurecore/shared';
import { api } from '@/lib/api';
import { ErrorAlert, Loading, PageHeader } from '@/components/ui';

function getLineOfBusinessLabel(line: string): string {
  const labels: Record<string, string> = {
    motor: 'Vehicle',
    home: 'Home',
    health: 'Health',
    life: 'Life',
    travel: 'Travel',
  };
  return labels[line] ?? line;
}

function getLineOfBusinessIcon(line: string): string {
  const icons: Record<string, string> = {
    motor: '🚗',
    home: '🏠',
    health: '🏥',
    life: '👨‍👩‍👧‍👦',
    travel: '✈️',
  };
  return icons[line] ?? '📋';
}

export default function ProductsPage() {
  const [products, setProducts] = useState<Product[] | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [category, setCategory] = useState<string>('');

  useEffect(() => {
    api.get<Product[]>('/products?pageSize=100').then((result) => setProducts(result.data)).catch(setError);
  }, []);

  const filteredProducts = products?.filter((p) => !category || p.lineOfBusiness === category) ?? [];

  const lines = ['motor', 'home', 'health', 'life', 'travel'];

  return (
    <div className="page">
      <PageHeader
        title="Insurance Plans"
        subtitle="Browse our available insurance products. All prices shown are illustrative demo estimates — not real insurance quotes."
      />
      <ErrorAlert error={error} />

      {!products ? (
        <Loading />
      ) : (
        <>
          <div className="card" style={{ marginBottom: 24 }}>
            <div className="row" style={{ flexWrap: 'wrap', gap: 8 }}>
              <button
                className={`btn ${!category ? 'primary' : 'outline'} btn-sm`}
                onClick={() => setCategory('')}
              >
                All Categories
              </button>
              {lines.map((line) => (
                <button
                  key={line}
                  className={`btn ${category === line ? 'primary' : 'outline'} btn-sm`}
                  onClick={() => setCategory(line)}
                >
                  {getLineOfBusinessIcon(line)} {getLineOfBusinessLabel(line)}
                </button>
              ))}
            </div>
          </div>

          <div className="grid cols-3">
            {filteredProducts.map((product) => (
              <article key={product.id} className="product-card">
                <div className="product-header">
                  <span className="product-icon">{getLineOfBusinessIcon(product.lineOfBusiness)}</span>
                  <h3 className="product-name">{product.name}</h3>
                </div>
                <p className="product-desc">{product.description}</p>
                <div className="product-coverages">
                  {product.coverages?.slice(0, 3).map((c) => (
                    <span key={c.id} className="coverage-tag">{c.name}</span>
                  ))}
                  {product.coverages && product.coverages.length > 3 && (
                    <span className="coverage-tag">+{product.coverages.length - 3} more</span>
                  )}
                </div>
                <Link href={`/products/${product.id}`} className="btn outline btn-block mt-3">
                  View Details
                </Link>
              </article>
            ))}
            {filteredProducts.length === 0 && (
              <div className="col-span-3" style={{ textAlign: 'center', padding: 48 }}>
                <p className="muted">No products found in this category.</p>
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}